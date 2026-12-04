use std::collections::{HashMap, HashSet};
use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::{Client, Response, StatusCode, header, redirect::Policy};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::{sync::Mutex, time::Instant};
use url::{Host, Url};

use crate::{
    CaptureError,
    extract::{self, Block, Part},
    policy::{addresses, page_url, scoped_url},
    robots::Robots,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub url: String,
    pub images: bool,
    pub max_bytes: usize,
}

#[derive(Serialize)]
pub struct Asset {
    digest: String,
    mime: &'static str,
    data: String,
}

#[derive(Serialize)]
pub struct Capture {
    title: String,
    url: String,
    source: String,
    summary: String,
    blocks: Vec<Block>,
    assets: Vec<Asset>,
    omitted: usize,
    links: Vec<Link>,
}

#[derive(Serialize)]
struct Link {
    url: String,
    label: String,
}

#[derive(Default)]
pub struct Capturer {
    last_request: Mutex<Option<Instant>>,
    one_capture: Mutex<()>,
}

const MAX_REDIRECTS: usize = 4;
const MAX_DOCUMENT: usize = 2 * 1024 * 1024;
const MAX_IMAGE: usize = 900 * 1024;
const MAX_IMAGES: usize = 4;
const MAX_ROBOTS: usize = 512 * 1024;

impl Capturer {
    pub async fn run(&self, request: Request) -> Result<Capture, CaptureError> {
        let _guard = self
            .one_capture
            .try_lock()
            .map_err(|_| CaptureError::Busy)?;
        let url = page_url(&request.url)?;
        let mut budget = request.max_bytes.clamp(1_048_576, 10_485_760);
        tokio::time::timeout(
            Duration::from_secs(46),
            self.download(request.images, url, &mut budget),
        )
        .await
        .map_err(|_| CaptureError::Network)?
    }

    async fn request(&self, url: &Url, delay: Duration) -> Result<Response, CaptureError> {
        let allowed = addresses(url).await?;
        let mut builder = Client::builder()
            .redirect(Policy::none())
            .no_proxy()
            .timeout(Duration::from_secs(10))
            .connect_timeout(Duration::from_secs(5))
            .user_agent("PocketWeb/0.1")
            .pool_max_idle_per_host(0);
        if let Some(Host::Domain(host)) = url.host() {
            builder = builder.resolve_to_addrs(host, &allowed);
        }
        let client = builder.build().map_err(|_| CaptureError::Network)?;
        let mut last_request = self.last_request.lock().await;
        if let Some(last) = *last_request {
            tokio::time::sleep_until(last + delay).await;
        }
        *last_request = Some(Instant::now());
        drop(last_request);

        client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| CaptureError::Network)
    }

    async fn follow(
        &self,
        start: Url,
        scope: &Url,
        robots: Option<&Robots>,
    ) -> Result<(Url, Response), CaptureError> {
        let mut current = start;
        let mut visited = HashSet::new();
        for _ in 0..=MAX_REDIRECTS {
            if !visited.insert(current.clone()) {
                return Err(CaptureError::Redirect);
            }
            if robots.is_some_and(|policy| !policy.allows(&current)) {
                return Err(CaptureError::Robots);
            }
            let delay = robots.map_or(Duration::from_secs(1), Robots::delay);
            if delay > Duration::from_secs(12) {
                return Err(CaptureError::Rate);
            }
            let response = self.request(&current, delay).await?;
            match response.status().as_u16() {
                301 | 302 | 303 | 307 | 308 => {
                    let location = response
                        .headers()
                        .get(header::LOCATION)
                        .and_then(|value| value.to_str().ok())
                        .ok_or(CaptureError::Redirect)?;
                    current = scoped_url(&current, location, scope)?;
                }
                _ => return Ok((current, response)),
            }
        }
        Err(CaptureError::Redirect)
    }

    async fn robots(&self, scope: &Url, budget: &mut usize) -> Result<Robots, CaptureError> {
        let robots_url = scope
            .join("/robots.txt")
            .map_err(|_| CaptureError::Robots)?;
        let (_, response) = self.follow(robots_url, scope, None).await?;
        if matches!(response.status(), StatusCode::NOT_FOUND | StatusCode::GONE) {
            return Ok(Robots::default());
        }
        if response.status() == StatusCode::TOO_MANY_REQUESTS {
            return Err(CaptureError::Rate);
        }
        if !response.status().is_success() {
            return Err(CaptureError::Robots);
        }
        let raw = body(response, MAX_ROBOTS, budget).await?;
        Ok(Robots::parse(&String::from_utf8_lossy(&raw)))
    }

    async fn download(
        &self,
        images: bool,
        scope: Url,
        budget: &mut usize,
    ) -> Result<Capture, CaptureError> {
        let robots = self.robots(&scope, budget).await?;
        let (url, response) = self.follow(scope.clone(), &scope, Some(&robots)).await?;
        if response.status() == StatusCode::TOO_MANY_REQUESTS {
            return Err(CaptureError::Rate);
        }
        if !response.status().is_success()
            || response
                .headers()
                .get_all("x-robots-tag")
                .iter()
                .any(|value| value.to_str().is_ok_and(extract::restricted_policy))
        {
            return Err(CaptureError::Restricted);
        }
        let mime = content_type(&response);
        if !matches!(mime, "text/html" | "application/xhtml+xml" | "text/plain") {
            return Err(CaptureError::Format);
        }
        let plain = mime == "text/plain";
        let document = body(response, MAX_DOCUMENT, budget).await?;
        let source = url.host_str().unwrap_or_default().to_owned();
        let extraction_source = source.clone();
        let extracted = tokio::task::spawn_blocking(move || {
            let text = String::from_utf8_lossy(&document);
            if plain {
                let escaped = text
                    .replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;");
                extract::extract(
                    &format!(
                        "<main>{}</main>",
                        escaped
                            .split("\n\n")
                            .take(550)
                            .map(|piece| format!("<p>{piece}</p>"))
                            .collect::<String>()
                    ),
                    &extraction_source,
                )
            } else {
                extract::extract(&text, &extraction_source)
            }
        })
        .await
        .map_err(|_| CaptureError::Empty)??;

        let mut blocks = Vec::new();
        let mut assets = HashMap::new();
        let mut fetched: HashMap<Url, Option<String>> = HashMap::new();
        let mut omitted = extracted.omitted;
        for part in extracted.parts {
            match part {
                Part::Block(block) => blocks.push(block),
                Part::Image { url: asset, alt } if images => {
                    let Ok(asset_url) = scoped_url(&url, &asset, &scope) else {
                        omitted += 1;
                        continue;
                    };
                    let digest = if let Some(prior) = fetched.get(&asset_url) {
                        prior.clone()
                    } else if fetched.len() < MAX_IMAGES && *budget > 0 {
                        let found = self
                            .asset(asset_url.clone(), &scope, &robots, budget)
                            .await
                            .ok();
                        let hash = found.map(|asset| {
                            let hash = asset.digest.clone();
                            assets.entry(hash.clone()).or_insert(asset);
                            hash
                        });
                        fetched.insert(asset_url, hash.clone());
                        hash
                    } else {
                        None
                    };
                    if let Some(asset) = digest {
                        blocks.push(Block::Image { text: alt, asset });
                    } else {
                        omitted += 1;
                    }
                }
                _ => omitted += 1,
            }
        }
        let mut assets: Vec<_> = assets.into_values().collect();
        assets.sort_unstable_by(|a, b| a.digest.cmp(&b.digest));
        let mut seen_links = HashSet::new();
        let links = extracted
            .links
            .into_iter()
            .filter_map(|(location, label)| {
                let address = url.join(&location).ok()?;
                let address = page_url(address.as_str()).ok()?;
                (address != url && seen_links.insert(address.clone())).then(|| Link {
                    url: address.into(),
                    label,
                })
            })
            .collect();
        Ok(Capture {
            title: extracted.title,
            url: url.into(),
            source,
            summary: extracted.summary,
            blocks,
            assets,
            omitted,
            links,
        })
    }

    async fn asset(
        &self,
        url: Url,
        scope: &Url,
        robots: &Robots,
        budget: &mut usize,
    ) -> Result<Asset, CaptureError> {
        let (_, response) = self.follow(url, scope, Some(robots)).await?;
        if !response.status().is_success() {
            return Err(CaptureError::Network);
        }
        let mime = match content_type(&response) {
            "image/jpeg" => "image/jpeg",
            "image/png" => "image/png",
            "image/webp" => "image/webp",
            _ => return Err(CaptureError::Format),
        };
        let raw = body(response, MAX_IMAGE, budget).await?;
        if !dimensions(&raw, mime).is_some_and(|(width, height)| {
            width > 0
                && height > 0
                && width <= 4096
                && height <= 4096
                && width * height <= 8_000_000
        }) {
            return Err(CaptureError::Format);
        }
        Ok(Asset {
            digest: format!("{:x}", Sha256::digest(&raw)),
            mime,
            data: STANDARD.encode(raw),
        })
    }
}

fn content_type(response: &Response) -> &str {
    response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
}

async fn body(
    mut response: Response,
    max: usize,
    budget: &mut usize,
) -> Result<Vec<u8>, CaptureError> {
    let allowed = max.min(*budget);
    if response
        .content_length()
        .is_some_and(|length| length > allowed as u64)
    {
        return Err(CaptureError::Limit);
    }
    let mut buffer = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| CaptureError::Network)? {
        *budget = budget.saturating_sub(chunk.len());
        if buffer.len() + chunk.len() > allowed {
            return Err(CaptureError::Limit);
        }
        buffer.extend_from_slice(&chunk);
    }
    Ok(buffer)
}

fn dimensions(raw: &[u8], mime: &str) -> Option<(u32, u32)> {
    match mime {
        "image/png" if raw.starts_with(b"\x89PNG\r\n\x1a\n") && raw.get(12..16)? == b"IHDR" => {
            Some((
                u32::from_be_bytes(raw.get(16..20)?.try_into().ok()?),
                u32::from_be_bytes(raw.get(20..24)?.try_into().ok()?),
            ))
        }
        "image/jpeg" if raw.starts_with(b"\xff\xd8") => {
            let mut cursor = 2;
            while raw.get(cursor) == Some(&0xff) {
                cursor += 1;
                let marker = *raw.get(cursor)?;
                if marker == 0xff {
                    continue;
                }
                if matches!(marker, 0xd9 | 0xda) {
                    break;
                }
                let length = usize::from(u16::from_be_bytes(
                    raw.get(cursor + 1..cursor + 3)?.try_into().ok()?,
                ));
                if length < 2 {
                    return None;
                }
                if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf)
                    && length >= 8
                {
                    let height =
                        u16::from_be_bytes(raw.get(cursor + 4..cursor + 6)?.try_into().ok()?);
                    let width =
                        u16::from_be_bytes(raw.get(cursor + 6..cursor + 8)?.try_into().ok()?);
                    return Some((u32::from(width), u32::from(height)));
                }
                cursor += length + 1;
            }
            None
        }
        "image/webp" if raw.starts_with(b"RIFF") && raw.get(8..12)? == b"WEBP" => {
            match raw.get(12..16)? {
                b"VP8X" if raw.get(20)? & 0x02 == 0 => {
                    let size = |i| {
                        Some(
                            1 + u32::from_le_bytes([
                                *raw.get(i)?,
                                *raw.get(i + 1)?,
                                *raw.get(i + 2)?,
                                0,
                            ]),
                        )
                    };
                    Some((size(24)?, size(27)?))
                }
                b"VP8L" if *raw.get(20)? == 0x2f => {
                    let packed = u32::from_le_bytes(raw.get(21..25)?.try_into().ok()?);
                    Some(((packed & 0x3fff) + 1, ((packed >> 14) & 0x3fff) + 1))
                }
                b"VP8 " if raw.get(23..26)? == b"\x9d\x01\x2a" => {
                    let width = u16::from_le_bytes(raw.get(26..28)?.try_into().ok()?) & 0x3fff;
                    let height = u16::from_le_bytes(raw.get(28..30)?.try_into().ok()?) & 0x3fff;
                    Some((u32::from(width), u32::from(height)))
                }
                _ => None,
            }
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raster_headers_verify_type_and_size() {
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x20\0\0\0\x10";
        assert_eq!(dimensions(png, "image/png"), Some((32, 16)));
        assert_eq!(dimensions(png, "image/webp"), None);
        assert_eq!(dimensions(&png[..19], "image/png"), None);
        assert_eq!(dimensions(b"<svg></svg>", "image/png"), None);
    }
}
