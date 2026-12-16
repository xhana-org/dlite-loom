//! Single source of truth for mapping file extensions to preview strategies.

use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FormatStrategy {
    /// Pre-packed Shana mesh cache or raw SMSH meshbin.
    ShmcMesh,
    /// Standard 3D mesh formats converted to SMSH meshbin on the host.
    ModelMesh,
    /// Spreadsheets and delimited tables rendered as a grid.
    Spreadsheet,
    /// PDF and PDF-compatible Adobe Illustrator streams.
    Pdf,
    /// Photoshop composite rasterized to PNG.
    Psd,
    /// TIFF first page rasterized to PNG.
    Tiff,
    /// DOS EPS embedded TIFF preview rasterized to PNG.
    Eps,
    /// Camera RAW embedded JPEG preview.
    RawImage,
    /// SolidWorks / Inventor OLE embedded PNG/BMP preview.
    SolidCad,
    /// Native webview image with its MIME type.
    NativeImage(&'static str),
    /// Plain text / source code (default fallback).
    Text,
}

/// Classifies `path` by its lowercase extension into a single preview strategy.
pub fn classify(path: &Path) -> (FormatStrategy, String) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let strategy = match ext.as_str() {
        "shmc" | "meshbin" => FormatStrategy::ShmcMesh,
        "stl" | "obj" | "fbx" | "glb" | "gltf" => FormatStrategy::ModelMesh,
        "xlsx" | "xlsm" | "xls" | "csv" => FormatStrategy::Spreadsheet,
        "pdf" | "ai" => FormatStrategy::Pdf,
        "psd" => FormatStrategy::Psd,
        "tif" | "tiff" => FormatStrategy::Tiff,
        "eps" => FormatStrategy::Eps,
        "cr2" | "nef" => FormatStrategy::RawImage,
        "sldprt" | "sldasm" | "slddrw" | "ipt" | "iam" | "idw" => FormatStrategy::SolidCad,
        "png" => FormatStrategy::NativeImage("image/png"),
        "jpg" | "jpeg" | "jfif" | "jfi" | "jif" | "jpe" | "pjpeg" | "pjp" => {
            FormatStrategy::NativeImage("image/jpeg")
        }
        "gif" => FormatStrategy::NativeImage("image/gif"),
        "webp" => FormatStrategy::NativeImage("image/webp"),
        "svg" => FormatStrategy::NativeImage("image/svg+xml"),
        "bmp" => FormatStrategy::NativeImage("image/bmp"),
        "ico" => FormatStrategy::NativeImage("image/x-icon"),
        "avif" => FormatStrategy::NativeImage("image/avif"),
        _ => FormatStrategy::Text,
    };
    (strategy, ext)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_supported_formats_consistently() {
        assert_eq!(classify(Path::new("part.SHMC")).0, FormatStrategy::ShmcMesh);
        assert_eq!(classify(Path::new("mesh.fbx")).0, FormatStrategy::ModelMesh);
        assert_eq!(classify(Path::new("sheet.xlsx")).0, FormatStrategy::Spreadsheet);
        assert_eq!(classify(Path::new("art.ai")).0, FormatStrategy::Pdf);
        assert_eq!(classify(Path::new("comp.psd")).0, FormatStrategy::Psd);
        assert_eq!(classify(Path::new("scan.tiff")).0, FormatStrategy::Tiff);
        assert_eq!(classify(Path::new("vector.eps")).0, FormatStrategy::Eps);
        assert_eq!(classify(Path::new("photo.CR2")).0, FormatStrategy::RawImage);
        assert_eq!(classify(Path::new("assy.sldasm")).0, FormatStrategy::SolidCad);
        assert_eq!(classify(Path::new("pic.jfif")).0, FormatStrategy::NativeImage("image/jpeg"));
        assert_eq!(classify(Path::new("main.rs")).0, FormatStrategy::Text);
    }
}
