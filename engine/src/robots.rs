use std::time::Duration;
use url::Url;

#[derive(Default)]
struct Group {
    agents: Vec<String>,
    rules: Vec<Rule>,
    delay: Option<f64>,
}

struct Rule {
    path: String,
    allow: bool,
}

#[derive(Default)]
pub struct Robots {
    groups: Vec<Group>,
}

fn normalized(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut result = String::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Some(encoded) = value.get(i + 1..i + 3)
            && let Ok(decoded) = u8::from_str_radix(encoded, 16)
        {
            if decoded.is_ascii_alphanumeric() || matches!(decoded, b'-' | b'.' | b'_' | b'~') {
                result.push(decoded as char);
            } else {
                result.push_str(&format!("%{decoded:02X}"));
            }
            i += 3;
            continue;
        }
        if bytes[i].is_ascii() {
            result.push(bytes[i] as char);
        } else {
            result.push_str(&format!("%{:02X}", bytes[i]));
        }
        i += 1;
    }
    result
}

fn matches(path: &str, pattern: &str) -> bool {
    let exact = pattern.ends_with('$');
    let pattern = pattern.strip_suffix('$').unwrap_or(pattern);
    let mut pieces = pattern.split('*');
    let Some(mut remaining) = path.strip_prefix(pieces.next().unwrap_or_default()) else {
        return false;
    };
    let mut pieces = pieces.peekable();
    while let Some(piece) = pieces.next() {
        if exact && pieces.peek().is_none() {
            return remaining.ends_with(piece);
        }
        let Some((_, rest)) = remaining
            .split_once(piece)
            .or_else(|| piece.is_empty().then_some(("", remaining)))
        else {
            return false;
        };
        remaining = rest;
    }
    !exact || remaining.is_empty()
}

impl Robots {
    pub fn parse(raw: &str) -> Self {
        let mut groups = Vec::new();
        let mut current = Group::default();
        for line in raw.lines() {
            let line = line.split('#').next().unwrap_or_default();
            let Some((field, value)) = line.split_once(':') else {
                continue;
            };
            let value = value.trim();
            match field.trim().to_ascii_lowercase().as_str() {
                "user-agent" if !value.is_empty() => {
                    if !current.rules.is_empty() || current.delay.is_some() {
                        groups.push(std::mem::take(&mut current));
                    }
                    current.agents.push(value.to_ascii_lowercase());
                }
                field @ ("allow" | "disallow")
                    if !current.agents.is_empty() && value.starts_with('/') =>
                {
                    current.rules.push(Rule {
                        path: normalized(value),
                        allow: field == "allow",
                    });
                }
                "crawl-delay" if !current.agents.is_empty() => {
                    current.delay = value
                        .parse::<f64>()
                        .ok()
                        .filter(|delay| delay.is_finite() && *delay >= 0.0);
                }
                _ => {}
            }
        }
        if !current.agents.is_empty() {
            groups.push(current);
        }
        Self { groups }
    }

    fn selected_groups(&self) -> impl Iterator<Item = &Group> {
        let has_named = self
            .groups
            .iter()
            .any(|group| group.agents.iter().any(|agent| agent == "pocketweb"));
        self.groups.iter().filter(move |group| {
            group
                .agents
                .iter()
                .any(|agent| agent == if has_named { "pocketweb" } else { "*" })
        })
    }

    pub fn allows(&self, url: &Url) -> bool {
        let path = if let Some(query) = url.query() {
            format!("{}?{query}", url.path())
        } else {
            url.path().to_owned()
        };
        let path = normalized(&path);
        self.selected_groups()
            .flat_map(|group| &group.rules)
            .filter(|rule| matches(&path, &rule.path))
            .max_by_key(|rule| {
                (
                    rule.path
                        .bytes()
                        .filter(|byte| !matches!(byte, b'*' | b'$'))
                        .count(),
                    rule.allow,
                )
            })
            .is_none_or(|rule| rule.allow)
    }

    pub fn delay(&self) -> Duration {
        let seconds = self
            .selected_groups()
            .filter_map(|group| group.delay)
            .fold(1.0, f64::max);
        Duration::from_secs_f64(seconds.min(3600.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn longest_rule_and_agent_name_win() {
        let rules = Robots::parse(
            "User-agent: *\nDisallow: /\n\nUser-agent: PocketWeb\nDisallow: /private\nAllow: /private/help$\nCrawl-delay: 2",
        );
        let allowed =
            |path| rules.allows(&Url::parse(&format!("https://example.org{path}")).unwrap());
        assert!(allowed("/"));
        assert!(!allowed("/private"));
        assert!(allowed("/private/help"));
        assert!(!allowed("/private/help/subpath"));
        assert_eq!(rules.delay(), Duration::from_secs(2));
    }

    #[test]
    fn wildcards_queries_and_encoded_unreserved_match() {
        let rules =
            Robots::parse("User-agent: *\nDisallow: /download/*?key=*\nDisallow: /public/~private");
        for path in ["/download/a?key=123", "/public/%7eprivate"] {
            let url = Url::parse(&format!("https://example.org{path}")).unwrap();
            assert!(!rules.allows(&url), "{path}");
        }
    }
}
