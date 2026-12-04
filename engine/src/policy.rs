use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;
use url::{Host, Url};

use crate::CaptureError;

pub fn page_url(raw: &str) -> Result<Url, CaptureError> {
    let mut url = Url::parse(raw).map_err(|_| CaptureError::Address)?;
    if raw.len() > 4096
        || !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err(CaptureError::Address);
    }
    match url.host().ok_or(CaptureError::Address)? {
        Host::Domain(host) => {
            if !host.contains('.')
                || host.ends_with('.')
                || host.ends_with(".localhost")
                || host.ends_with(".local")
            {
                return Err(CaptureError::Private);
            }
        }
        Host::Ipv4(ip) if !public_v4(ip) => return Err(CaptureError::Private),
        Host::Ipv6(ip) if !public_v6(ip) => return Err(CaptureError::Private),
        _ => {}
    }
    url.set_fragment(None);
    Ok(url)
}

pub fn scoped_url(current: &Url, location: &str, scope: &Url) -> Result<Url, CaptureError> {
    let joined = current.join(location).map_err(|_| CaptureError::Address)?;
    let next = page_url(joined.as_str())?;
    if next.origin() != scope.origin() {
        return Err(CaptureError::Scope);
    }
    Ok(next)
}

fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && (b == 168 || (b == 0 && c <= 2) || (b == 88 && c == 99)))
        || (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100)))
        || (a == 203 && b == 0 && c == 113))
}

fn public_v6(ip: Ipv6Addr) -> bool {
    let [a, b, ..] = ip.segments();
    (0x2000..=0x3fff).contains(&a)
        && a != 0x2002
        && a != 0x3fff
        && !(a == 0x2001 && (b < 0x0200 || b == 0x0db8))
}

fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => public_v4(ip),
        IpAddr::V6(ip) => public_v6(ip),
    }
}

pub async fn addresses(url: &Url) -> Result<Vec<SocketAddr>, CaptureError> {
    let port = url.port_or_known_default().ok_or(CaptureError::Address)?;
    let host = url.host().ok_or(CaptureError::Address)?;
    let addresses: Vec<_> = match host {
        Host::Domain(domain) => tokio::time::timeout(
            Duration::from_secs(4),
            tokio::net::lookup_host((domain, port)),
        )
        .await
        .map_err(|_| CaptureError::Network)?
        .map_err(|_| CaptureError::Network)?
        .take(33)
        .collect(),
        Host::Ipv4(ip) => vec![SocketAddr::new(ip.into(), port)],
        Host::Ipv6(ip) => vec![SocketAddr::new(ip.into(), port)],
    };
    if addresses.is_empty() || addresses.len() > 32 {
        return Err(CaptureError::Network);
    }
    if addresses.iter().any(|address| !public(address.ip())) {
        return Err(CaptureError::Private);
    }
    Ok(addresses)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn address_classes_and_schemes() {
        let cases = [
            ("https://example.org/a", true),
            ("https://9.9.9.9/", true),
            ("https://[2606:4700:4700::1111]/", true),
            ("https://[::1]/", false),
            ("http://127.0.0.1/", false),
            ("http://10.23.1.4/", false),
            ("http://100.64.1.4/", false),
            ("http://169.254.1.4/", false),
            ("https://[fe80::a]/", false),
            ("https://[::ffff:10.1.1.1]/", false),
            ("https://192.0.2.1/", false),
            ("https://localhost/", false),
            ("https://reader.local/", false),
            ("https://example.org:8443/", false),
            ("https://a@example.org/", false),
            ("file:///tmp/hello", false),
        ];
        for (address, expected) in cases {
            assert_eq!(page_url(address).is_ok(), expected, "{address}");
        }
    }

    #[test]
    fn redirect_scope_is_exact_origin() {
        let origin = page_url("https://example.org/pages/start").unwrap();
        assert_eq!(
            scoped_url(&origin, "../next#content", &origin)
                .unwrap()
                .as_str(),
            "https://example.org/next"
        );
        assert!(matches!(
            scoped_url(&origin, "https://other.example.org/", &origin),
            Err(CaptureError::Scope)
        ));
        assert!(matches!(
            scoped_url(&origin, "http://example.org/", &origin),
            Err(CaptureError::Scope)
        ));
    }
}
