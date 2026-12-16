//! TIFF first-page and DOS EPS embedded TIFF preview decoders -> PNG bytes.

use std::io::{BufReader, Cursor, Read, Seek, SeekFrom};
use std::path::Path;

use super::raster::{downscale, encode_png, scaled_dims};

const EPS_MAGIC: [u8; 4] = [0xC5, 0xD0, 0xD3, 0xC6];
const EPS_HEADER_LEN: usize = 30;

pub fn tiff_to_png(path: &Path, max_width: usize) -> Result<Vec<u8>, String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let (width, height, channels, pixels) = decode_first_page(BufReader::new(file))?;
    let (out_w, out_h) = scaled_dims(width, height, max_width);
    let scaled = downscale(&pixels, channels, width, height, out_w, out_h);
    encode_png(&scaled, out_w as u32, out_h as u32, channels)
}

pub fn eps_to_png(path: &Path) -> Result<Vec<u8>, String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let file_len = file.metadata().map_err(|e| e.to_string())?.len();
    if file_len < EPS_HEADER_LEN as u64 {
        return Err("eps: no embedded preview".into());
    }
    let mut header = [0u8; EPS_HEADER_LEN];
    file.read_exact(&mut header).map_err(|_| "eps: unreadable".to_string())?;
    if header[..4] != EPS_MAGIC {
        return Err("eps: no embedded preview".into());
    }
    let u32le = |at: usize| u32::from_le_bytes(header[at..at + 4].try_into().unwrap());
    let (tiff_start, tiff_len) = (u32le(20), u32le(24));
    if tiff_len == 0 || u64::from(tiff_start) + u64::from(tiff_len) > file_len {
        return Err("eps: no embedded preview".into());
    }
    file.seek(SeekFrom::Start(tiff_start.into())).map_err(|_| "eps: unreadable".to_string())?;
    let mut tiff_bytes = vec![0u8; tiff_len as usize];
    file.read_exact(&mut tiff_bytes).map_err(|_| "eps: unreadable".to_string())?;
    let (width, height, channels, pixels) = decode_first_page(Cursor::new(&tiff_bytes))?;
    encode_png(&pixels, width as u32, height as u32, channels)
}

fn decode_first_page<R: Read + Seek>(reader: R) -> Result<(usize, usize, usize, Vec<u8>), String> {
    let mut decoder = tiff::decoder::Decoder::new(reader).map_err(|e| e.to_string())?;
    let (width, height) = decoder.dimensions().map_err(|e| e.to_string())?;
    let color = decoder.colortype().map_err(|e| e.to_string())?;
    let channels: usize = match color {
        tiff::ColorType::Gray(_) => 1,
        tiff::ColorType::GrayA(_) => 2,
        tiff::ColorType::RGB(_) | tiff::ColorType::YCbCr(_) => 3,
        tiff::ColorType::RGBA(_) | tiff::ColorType::CMYK(_) => 4,
        _ => return Err("tiff: unsupported color type".into()),
    };
    let pixels: Vec<u8> = match decoder.read_image().map_err(|e| e.to_string())? {
        tiff::decoder::DecodingResult::U8(v) => v,
        tiff::decoder::DecodingResult::U16(v) => v.iter().map(|&s| (s >> 8) as u8).collect(),
        _ => return Err("tiff: unsupported bit depth".into()),
    };
    let (width, height) = (width as usize, height as usize);
    if pixels.len() != width * height * channels {
        return Err("tiff: unreadable".into());
    }
    if matches!(color, tiff::ColorType::CMYK(_)) {
        let mut rgb = Vec::with_capacity(pixels.len() / 4 * 3);
        for px in pixels.chunks_exact(4) {
            let k = 255 - u16::from(px[3]);
            for ch in 0..3 {
                rgb.push(((255 - u16::from(px[ch])) * k / 255) as u8);
            }
        }
        Ok((width, height, 3, rgb))
    } else {
        Ok((width, height, channels, pixels))
    }
}
