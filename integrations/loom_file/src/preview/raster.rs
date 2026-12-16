//! Box-average downscaling and PNG encoding shared by raster preview decoders.

pub fn scaled_dims(width: usize, height: usize, max_width: usize) -> (usize, usize) {
    if width <= max_width {
        (width, height)
    } else {
        (max_width, ((height * max_width + width / 2) / width).max(1))
    }
}

pub fn downscale(
    pixels: &[u8],
    channels: usize,
    width: usize,
    height: usize,
    out_w: usize,
    out_h: usize,
) -> Vec<u8> {
    if (width, height) == (out_w, out_h) {
        return pixels.to_vec();
    }
    let mut out = vec![0u8; out_w * out_h * channels];
    for oy in 0..out_h {
        let y0 = oy * height / out_h;
        let y1 = ((oy + 1) * height / out_h).max(y0 + 1);
        for ox in 0..out_w {
            let x0 = ox * width / out_w;
            let x1 = ((ox + 1) * width / out_w).max(x0 + 1);
            let area = (y1 - y0) * (x1 - x0);
            for c in 0..channels {
                let mut sum = 0usize;
                for y in y0..y1 {
                    for x in x0..x1 {
                        sum += usize::from(pixels[(y * width + x) * channels + c]);
                    }
                }
                out[(oy * out_w + ox) * channels + c] = (sum / area) as u8;
            }
        }
    }
    out
}

pub fn encode_png(
    pixels: &[u8],
    width: u32,
    height: u32,
    channels: usize,
) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(match channels {
            1 => png::ColorType::Grayscale,
            2 => png::ColorType::GrayscaleAlpha,
            3 => png::ColorType::Rgb,
            _ => png::ColorType::Rgba,
        });
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(pixels).map_err(|e| e.to_string())?;
    }
    Ok(out)
}
