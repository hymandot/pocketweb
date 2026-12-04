use scraper::{ElementRef, Html, Selector};
use serde::Serialize;

use crate::CaptureError;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Block {
    Heading { text: String },
    Paragraph { text: String },
    Bullet { text: String },
    Quote { text: String },
    Image { text: String, asset: String },
}

#[derive(Debug)]
pub enum Part {
    Block(Block),
    Image { url: String, alt: String },
    Omitted,
}

#[derive(Debug)]
pub struct Extracted {
    pub title: String,
    pub summary: String,
    pub parts: Vec<Part>,
    pub omitted: usize,
    pub links: Vec<(String, String)>,
}

fn selector(value: &str) -> Selector {
    Selector::parse(value).expect("constant selector is valid")
}

fn clean(raw: &str, max_chars: usize) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|character| !character.is_control())
        .take(max_chars)
        .collect()
}

fn visible(element: ElementRef<'_>) -> bool {
    !matches!(
        element.value().name(),
        "script"
            | "style"
            | "nav"
            | "aside"
            | "footer"
            | "form"
            | "noscript"
            | "template"
            | "svg"
            | "button"
            | "head"
    ) && element.value().attr("hidden").is_none()
        && element.value().attr("aria-hidden") != Some("true")
}

fn block_text(element: ElementRef<'_>, limit: usize) -> String {
    let chunks = element.descendants().filter_map(|node| {
        let text = node.value().as_text()?;
        node.ancestors()
            .take_while(|ancestor| ancestor.id() != element.id())
            .filter_map(ElementRef::wrap)
            .all(visible)
            .then_some(&**text)
    });
    let text = chunks
        .scan(0, |bytes, chunk| {
            if *bytes >= limit * 5 {
                return None;
            }
            *bytes += chunk.len();
            Some(chunk)
        })
        .collect::<Vec<_>>()
        .concat();
    clean(&text, limit)
}

fn meta(page: &Html, query: &str, limit: usize) -> Option<String> {
    page.select(&selector(query))
        .filter_map(|node| node.value().attr("content"))
        .map(|content| clean(content, limit))
        .find(|content| !content.is_empty())
}

pub fn restricted_policy(value: &str) -> bool {
    value.split([',', ';', ':', ' ']).any(|word| {
        matches!(
            word.trim().to_ascii_lowercase().as_str(),
            "noarchive" | "noindex" | "none" | "nosnippet"
        )
    })
}

fn paywall(value: &serde_json::Value, depth: u8) -> bool {
    if depth > 16 {
        return false;
    }
    match value {
        serde_json::Value::Object(fields) => {
            fields.get("isAccessibleForFree").is_some_and(|field| {
                field.as_bool() == Some(false)
                    || field
                        .as_str()
                        .is_some_and(|value| value.eq_ignore_ascii_case("false"))
            }) || fields.values().any(|field| paywall(field, depth + 1))
        }
        serde_json::Value::Array(items) => items.iter().any(|item| paywall(item, depth + 1)),
        _ => false,
    }
}

pub fn extract(html: &str, source: &str) -> Result<Extracted, CaptureError> {
    let page = Html::parse_document(html);
    if page
        .select(&selector("meta[name]"))
        .filter(|tag| {
            tag.value().attr("name").is_some_and(|value| {
                ["robots", "pocketweb"]
                    .iter()
                    .any(|agent| value.eq_ignore_ascii_case(agent))
            })
        })
        .filter_map(|tag| tag.value().attr("content"))
        .any(restricted_policy)
    {
        return Err(CaptureError::Restricted);
    }
    if meta(&page, "meta[itemprop='isAccessibleForFree']", 10)
        .is_some_and(|value| value.eq_ignore_ascii_case("false"))
        || page
            .select(&selector("script[type='application/ld+json']"))
            .take(30)
            .any(|tag| {
                let raw = tag.text().collect::<String>();
                raw.len() < 200_000
                    && serde_json::from_str(&raw).is_ok_and(|value| paywall(&value, 0))
            })
    {
        return Err(CaptureError::Restricted);
    }

    let candidates = selector("article, main, [role=main]");
    let root = page
        .select(&candidates)
        .find(|node| node.ancestors().filter_map(ElementRef::wrap).all(visible))
        .or_else(|| page.select(&selector("body")).next())
        .ok_or(CaptureError::Empty)?;
    let title = meta(&page, "meta[property='og:title']", 250)
        .or_else(|| {
            root.select(&selector("h1"))
                .next()
                .map(|node| block_text(node, 250))
                .filter(|value| !value.is_empty())
        })
        .or_else(|| {
            page.select(&selector("title"))
                .next()
                .map(|node| block_text(node, 250))
                .filter(|value| !value.is_empty())
        })
        .unwrap_or_else(|| source.to_owned());
    let mut parts = Vec::new();
    let mut summary = meta(
        &page,
        "meta[name='description'],meta[property='og:description']",
        180,
    );
    let mut total_chars = 0;
    let mut omitted = 0;
    let selector =
        selector("h2,h3,h4,h5,p,li,blockquote,pre,dt,dd,figcaption,tr,img,video,audio,iframe");
    for node in root.select(&selector) {
        if !node.ancestors().filter_map(ElementRef::wrap).all(visible) {
            continue;
        }
        if parts.len() >= 550 || total_chars >= 220_000 {
            omitted += 1;
            break;
        }
        let name = node.value().name();
        if matches!(name, "video" | "audio" | "iframe") {
            parts.push(Part::Omitted);
            continue;
        }
        if name == "img" {
            let src = node
                .value()
                .attr("src")
                .or_else(|| node.value().attr("data-src"));
            if let Some(url) = src.filter(|value| !value.is_empty() && value.len() <= 4096) {
                let alt = clean(node.value().attr("alt").unwrap_or_default(), 400);
                parts.push(Part::Image {
                    url: url.to_owned(),
                    alt,
                });
            } else {
                parts.push(Part::Omitted);
            }
            continue;
        }
        if node
            .ancestors()
            .skip(1)
            .take_while(|ancestor| ancestor.id() != root.id())
            .filter_map(ElementRef::wrap)
            .any(|element| matches!(element.value().name(), "blockquote" | "li" | "pre" | "tr"))
        {
            continue;
        }
        let text = block_text(node, 12000);
        if text.is_empty() {
            continue;
        }
        total_chars += text.len();
        if name == "p" && summary.is_none() {
            summary = Some(text.chars().take(180).collect());
        }
        let block = match name {
            "h2" | "h3" | "h4" | "h5" | "dt" => Block::Heading { text },
            "li" => Block::Bullet { text },
            "blockquote" => Block::Quote { text },
            _ => Block::Paragraph { text },
        };
        parts.push(Part::Block(block));
    }
    if total_chars == 0 {
        let text = block_text(root, 12000);
        if text.is_empty() || text == title {
            return Err(CaptureError::Empty);
        }
        summary = Some(text.chars().take(180).collect());
        parts.push(Part::Block(Block::Paragraph { text }));
    }

    let links = root
        .select(&Selector::parse("a[href]").expect("constant selector is valid"))
        .filter(|node| node.ancestors().filter_map(ElementRef::wrap).all(visible))
        .filter_map(|node| {
            let href = node.value().attr("href")?;
            let label = block_text(node, 180);
            (!label.is_empty() && !href.starts_with('#') && href.len() <= 4096)
                .then(|| (href.to_owned(), label))
        })
        .take(32)
        .collect();

    Ok(Extracted {
        title,
        summary: summary.unwrap_or_default(),
        parts,
        omitted,
        links,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_article_structure_and_filters_navigation_and_scripts() {
        let page = r#"<title>Trail guide</title><nav><p>Menu</p></nav><main><h1>Day hike</h1><h2>Bring water</h2><p>Check <b>the map</b> before leaving.<script>discard()</script></p><ul><li>Lunch</li></ul><img src="/trail.jpg" alt="Trail"><aside><p>Sidebar</p></aside></main>"#;
        let output = extract(page, "example.org").unwrap();
        assert_eq!(output.title, "Day hike");
        assert_eq!(output.parts.len(), 4);
        assert!(
            matches!(&output.parts[1], Part::Block(Block::Paragraph { text }) if text == "Check the map before leaving.")
        );
        assert!(matches!(&output.parts[3], Part::Image { url, .. } if url == "/trail.jpg"));
    }

    #[test]
    fn honors_archive_and_access_metadata() {
        let examples = [
            "<meta name='robots' content='follow, noarchive'><main><p>Article</p></main>",
            "<meta itemprop='isAccessibleForFree' content='false'><p>Preview</p>",
            "<script type='application/ld+json'>{\"@graph\":[{\"isAccessibleForFree\":false}]}</script><p>Preview</p>",
        ];
        for page in examples {
            assert!(matches!(
                extract(page, "example.org"),
                Err(CaptureError::Restricted)
            ));
        }
    }
}
