//! Embedded JPEG extractor for TIFF-based camera RAW (.cr2, .nef) and OLE CAD (.sldprt, .ipt, ...).

use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

const MAX_IFDS: usize = 8;
const SCAN_STREAM_MAX: u64 = 4 * 1024 * 1024;
const SCAN_TOTAL_MAX: u64 = 32 * 1024 * 1024;

fn num_u16(bytes: &[u8], le: bool) -> u16 {
    let arr: [u8; 2] = bytes.try_into().unwrap();
    if le { u16::from_le_bytes(arr) } else { u16::from_be_bytes(arr) }
}

fn num_u32(bytes: &[u8], le: bool) -> u32 {
    let arr: [u8; 4] = bytes.try_into().unwrap();
    if le { u32::from_le_bytes(arr) } else { u32::from_be_bytes(arr) }
}

pub fn raw_embedded_jpeg(path: &Path) -> Result<Vec<u8>, String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let file_len = file.metadata().map_err(|e| e.to_string())?.len();
    let mut header = [0u8; 8];
    file.read_exact(&mut header).map_err(|_| "raw: unreadable".to_string())?;
    let le = if &header[..4] == b"II\x2A\x00" {
        true
    } else if &header[..4] == b"MM\x00\x2A" {
        false
    } else {
        return Err("raw: unreadable".into());
    };

    let mut pending = vec![num_u32(&header[4..8], le)];
    let mut visited = 0usize;
    let mut best: Option<(u32, u32)> = None;
    while let Some(ifd_offset) = pending.pop() {
        if ifd_offset == 0 || u64::from(ifd_offset) >= file_len || visited >= MAX_IFDS {
            continue;
        }
        visited += 1;
        if file.seek(SeekFrom::Start(ifd_offset.into())).is_err() {
            continue;
        }
        let mut count_bytes = [0u8; 2];
        if file.read_exact(&mut count_bytes).is_err() {
            continue;
        }
        let entry_count = usize::from(num_u16(&count_bytes, le)).min(512);
        let mut entries = vec![0u8; entry_count * 12 + 4];
        if file.read_exact(&mut entries).is_err() {
            continue;
        }
        let mut compression = None::<u32>;
        let mut strip = (None::<u32>, None::<u32>);
        let mut jpeg_if = (None::<u32>, None::<u32>);
        let mut subifd_arrays: Vec<(u32, u32)> = Vec::new();
        for entry in entries[..entry_count * 12].chunks_exact(12) {
            let tag = num_u16(&entry[..2], le);
            let field_type = num_u16(&entry[2..4], le);
            let value_count = num_u32(&entry[4..8], le);
            let inline = match (field_type, value_count) {
                (3, 1) => Some(u32::from(num_u16(&entry[8..10], le))),
                (4, 1) => Some(num_u32(&entry[8..12], le)),
                _ => None,
            };
            match tag {
                259 => compression = inline,
                273 => strip.0 = inline,
                279 => strip.1 = inline,
                0x0201 => jpeg_if.0 = inline,
                0x0202 => jpeg_if.1 = inline,
                0x014A if field_type == 4 => match value_count {
                    1 => pending.push(num_u32(&entry[8..12], le)),
                    n => subifd_arrays.push((num_u32(&entry[8..12], le), n.min(4))),
                },
                _ => {}
            }
        }
        pending.push(num_u32(&entries[entry_count * 12..], le));
        for (array_offset, n) in subifd_arrays {
            let mut offsets = vec![0u8; n as usize * 4];
            if file.seek(SeekFrom::Start(array_offset.into())).is_err()
                || file.read_exact(&mut offsets).is_err()
            {
                continue;
            }
            for chunk in offsets.chunks_exact(4) {
                pending.push(num_u32(chunk, le));
            }
        }
        let mut candidates = Vec::new();
        if compression == Some(6) {
            if let (Some(o), Some(l)) = strip {
                candidates.push((o, l));
            }
        }
        if let (Some(o), Some(l)) = jpeg_if {
            candidates.push((o, l));
        }
        for (o, l) in candidates {
            if best.is_none_or(|(_, best_len)| l > best_len) {
                best = Some((o, l));
            }
        }
    }

    let (offset, len) = best.ok_or("raw: no embedded preview")?;
    if len == 0 || u64::from(offset) + u64::from(len) > file_len {
        return Err("raw: no embedded preview".into());
    }
    file.seek(SeekFrom::Start(offset.into())).map_err(|_| "raw: unreadable".to_string())?;
    let mut jpeg = vec![0u8; len as usize];
    file.read_exact(&mut jpeg).map_err(|_| "raw: unreadable".to_string())?;
    if jpeg.get(..2) != Some(&[0xFF, 0xD8]) {
        return Err("raw: no embedded preview".into());
    }
    Ok(jpeg)
}

/// Extracts an embedded PNG or BMP preview from SolidWorks/Inventor OLE containers.
pub fn solid_embedded_preview(path: &Path) -> Result<(Vec<u8>, &'static str), String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut ole = cfb::CompoundFile::open(BufReader::new(file))
        .map_err(|_| "solid: unreadable file")?;
    let mut named = Vec::new();
    let mut property_sets = Vec::new();
    let mut small = Vec::new();
    for entry in ole.walk() {
        if !entry.is_stream() || entry.len() == 0 {
            continue;
        }
        let name = entry.name().to_string();
        let entry_path = entry.path().to_path_buf();
        if name == "PreviewPNG" {
            named.insert(0, entry_path);
        } else if name == "Preview" {
            named.push(entry_path);
        } else if name.starts_with('\u{5}') {
            property_sets.push(entry_path);
        } else if entry.len() <= SCAN_STREAM_MAX {
            small.push((entry_path, entry.len()));
        }
    }
    small.sort_by_key(|(_, len)| *len);
    let mut scanned = 0u64;
    for entry_path in named
        .into_iter()
        .chain(property_sets)
        .chain(small.into_iter().map(|(p, _)| p))
    {
        if scanned > SCAN_TOTAL_MAX {
            break;
        }
        let Ok(mut stream) = ole.open_stream(&entry_path) else {
            continue;
        };
        let len = stream.len().min(SCAN_STREAM_MAX);
        let mut buf = Vec::with_capacity(len as usize);
        if stream.by_ref().take(len).read_to_end(&mut buf).is_err() {
            continue;
        }
        scanned += len;
        if let Some(png) = find_png(&buf) {
            return Ok((png.to_vec(), "image/png"));
        }
        if let Some(bmp) = find_bmp(&buf) {
            return Ok((bmp.to_vec(), "image/bmp"));
        }
    }
    Err("solid: no embedded preview".into())
}

fn find_png(buf: &[u8]) -> Option<&[u8]> {
    const SIG: &[u8] = b"\x89PNG\r\n\x1a\n";
    let start = buf.windows(SIG.len()).position(|w| w == SIG)?;
    let png = &buf[start..];
    let mut at = SIG.len();
    while at + 8 <= png.len() {
        let len = u32::from_be_bytes(png[at..at + 4].try_into().ok()?) as usize;
        let chunk_type = &png[at + 4..at + 8];
        let end = at + 8 + len + 4;
        if end > png.len() {
            return None;
        }
        if chunk_type == b"IEND" {
            return Some(&png[..end]);
        }
        at = end;
    }
    None
}

fn find_bmp(buf: &[u8]) -> Option<&[u8]> {
    let mut at = 0;
    while at + 18 <= buf.len() {
        let rel = buf[at..].windows(2).position(|w| w == b"BM")?;
        let start = at + rel;
        if start + 18 <= buf.len() {
            let size = u32::from_le_bytes(buf[start + 2..start + 6].try_into().ok()?) as usize;
            let dib = u32::from_le_bytes(buf[start + 14..start + 18].try_into().ok()?);
            if size >= 58 && start + size <= buf.len() && matches!(dib, 12 | 40 | 108 | 124) {
                return Some(&buf[start..start + size]);
            }
        }
        at = start + 2;
    }
    None
}
