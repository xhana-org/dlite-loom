//! PSD composite image section decoder -> PNG bytes.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use super::raster::{downscale, encode_png, scaled_dims};

const MAX_PIXELS: usize = 150_000_000;

pub fn psd_to_png(path: &Path, max_width: usize) -> Result<Vec<u8>, String> {
    let (header, section) = read_composite_section(path)?;
    composite_png(&header, &section, max_width)
}

struct PsdHeader {
    channel_count: usize,
    width: usize,
    height: usize,
    depth: u16,
    color_mode: u16,
}

fn parse_header(bytes: &[u8; 26]) -> Result<PsdHeader, String> {
    if &bytes[..4] != b"8BPS" || bytes[4..6] != [0, 1] {
        return Err("psd: unreadable file".into());
    }
    Ok(PsdHeader {
        channel_count: usize::from(u16::from_be_bytes([bytes[12], bytes[13]])),
        height: u32::from_be_bytes(bytes[14..18].try_into().unwrap()) as usize,
        width: u32::from_be_bytes(bytes[18..22].try_into().unwrap()) as usize,
        depth: u16::from_be_bytes([bytes[22], bytes[23]]),
        color_mode: u16::from_be_bytes([bytes[24], bytes[25]]),
    })
}

fn read_composite_section(path: &Path) -> Result<(PsdHeader, Vec<u8>), String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut header_bytes = [0u8; 26];
    file.read_exact(&mut header_bytes)
        .map_err(|_| "psd: unreadable file".to_string())?;
    let header = parse_header(&header_bytes)?;
    let mut len = [0u8; 4];
    for _ in 0..3 {
        file.read_exact(&mut len)
            .map_err(|_| "psd: no composite image".to_string())?;
        file.seek(SeekFrom::Current(i64::from(u32::from_be_bytes(len))))
            .map_err(|e| e.to_string())?;
    }
    let mut section = Vec::new();
    file.read_to_end(&mut section).map_err(|e| e.to_string())?;
    Ok((header, section))
}

fn composite_png(header: &PsdHeader, image_section: &[u8], max_width: usize) -> Result<Vec<u8>, String> {
    if header.width == 0 || header.height == 0 {
        return Err("psd: unreadable file".into());
    }
    if header.width.saturating_mul(header.height) > MAX_PIXELS {
        return Err("psd: too large".into());
    }
    let needed: usize = match header.color_mode {
        1 => 1,
        3 => if header.channel_count >= 4 { 4 } else { 3 },
        4 => 4,
        _ => return Err("psd: unsupported color mode".into()),
    };
    if header.channel_count < needed {
        return Err("psd: unreadable file".into());
    }
    let bytes_per_sample: usize = match header.depth {
        8 => 1,
        16 => 2,
        _ => return Err("psd: unsupported bit depth".into()),
    };
    let pixel_count = header.width * header.height;
    let channel_bytes = pixel_count * bytes_per_sample;
    let compression = image_section
        .get(..2)
        .map(|b| u16::from_be_bytes([b[0], b[1]]))
        .ok_or("psd: no composite image")?;
    let body = &image_section[2..];
    let mut rle_rest: &[u8] = match compression {
        0 => body,
        1 => body
            .get(header.height * header.channel_count * 2..)
            .ok_or("psd: no composite image")?,
        _ => return Err("psd: unsupported compression".into()),
    };

    let (out_w, out_h) = scaled_dims(header.width, header.height, max_width);
    let mut planes: Vec<Vec<u8>> = Vec::with_capacity(needed);
    for c in 0..needed {
        let full: Vec<u8> = if compression == 0 {
            body.get(c * channel_bytes..(c + 1) * channel_bytes)
                .ok_or("psd: no composite image")?
                .to_vec()
        } else {
            let (plane, rest) = unpack_rle_channel(rle_rest, channel_bytes)?;
            rle_rest = rest;
            plane
        };
        let full: Vec<u8> = if bytes_per_sample == 2 {
            full.iter().step_by(2).copied().collect()
        } else {
            full
        };
        planes.push(downscale(&full, 1, header.width, header.height, out_w, out_h));
    }

    let out_channels = if header.color_mode == 4 { 3 } else { needed };
    let out_pixels = out_w * out_h;
    let mut pixels = vec![0u8; out_pixels * out_channels];
    match header.color_mode {
        1 => pixels.copy_from_slice(&planes[0]),
        3 => {
            for (c, plane) in planes.iter().enumerate() {
                for (i, &v) in plane.iter().enumerate() {
                    pixels[i * out_channels + c] = v;
                }
            }
            if needed == 4 {
                remove_white_matte(&mut pixels);
            }
        }
        4 => {
            for i in 0..out_pixels {
                let k = u16::from(planes[3][i]);
                pixels[i * 3] = ((u16::from(planes[0][i]) * k) / 255) as u8;
                pixels[i * 3 + 1] = ((u16::from(planes[1][i]) * k) / 255) as u8;
                pixels[i * 3 + 2] = ((u16::from(planes[2][i]) * k) / 255) as u8;
            }
        }
        _ => unreachable!(),
    }
    encode_png(&pixels, out_w as u32, out_h as u32, out_channels)
}

fn unpack_rle_channel(mut src: &[u8], out_len: usize) -> Result<(Vec<u8>, &[u8]), String> {
    let missing = || "psd: no composite image".to_string();
    let mut out = Vec::with_capacity(out_len);
    while out.len() < out_len {
        let (&op, rest) = src.split_first().ok_or_else(missing)?;
        if op < 128 {
            let n = usize::from(op) + 1;
            out.extend_from_slice(rest.get(..n).ok_or_else(missing)?);
            src = &rest[n..];
        } else if op == 128 {
            src = rest;
        } else {
            let n = 257 - usize::from(op);
            let (&value, rest) = rest.split_first().ok_or_else(missing)?;
            out.extend(std::iter::repeat_n(value, n));
            src = rest;
        }
    }
    if out.len() != out_len {
        return Err(missing());
    }
    Ok((out, src))
}

fn remove_white_matte(rgba: &mut [u8]) {
    for px in rgba.chunks_exact_mut(4) {
        let a = px[3];
        if a != 0 && a != 255 {
            let ra = 255.0 / f32::from(a);
            let inv = 255.0 * (1.0 - ra);
            for ch in 0..3 {
                px[ch] = (f32::from(px[ch]) * ra + inv) as u8;
            }
        }
    }
}
