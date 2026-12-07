"""The hosts cookie notices come from: "Skip common cookie notices" (docs/specs/f14-html-to-pdf.md §4.1).

Most cookie notices are drawn by a consent service's script, loaded from that service's own hosts. With
`notices: skip` the door (app/door.py) refuses connections to the hosts below, so the script never arrives
and the notice is never drawn. That is all: nothing of ours enters the page.

This list is our own work, under our licence. Each name was written down by hand from the service's own
public documentation, which is named beside it (read on 7 Dec 2026): the host its install snippet loads the
script from, or the hosts it tells site owners to allow in a Content-Security-Policy. No filter list was
read into it or copied from (EasyList Cookie and "I don't care about cookies" are GPL or CC BY-SA: charter
rule 3). A name is added the same way or not at all: a host nobody can source stays out.

A host matches an entry when it is that name or under it.
"""

from collections.abc import Callable

HOSTS = (
    # Cookiebot (Usercentrics). "Manually implementing Cookiebot CMP" loads `https://consent.cookiebot.com/uc.js`;
    # "What is Content Security Protocol?" lists the two hosts and their `.eu` forms for the European CDN.
    # https://support.cookiebot.com/hc/en-us/articles/10714664673564-Manually-implementing-Cookiebot-CMP
    # https://support.cookiebot.com/hc/en-us/articles/360018907220
    "consent.cookiebot.com",
    "consentcdn.cookiebot.com",
    "consent.cookiebot.eu",
    "consentcdn.cookiebot.eu",
    # OneTrust and CookiePro. "Configuring a Content Security Policy with OneTrust CDN": the script source is
    # `cdn.cookielaw.org`, and `cookie-cdn.cookiepro.com` for CookiePro.
    # https://developer.onetrust.com/onetrust/docs/content-security-policy-cdn
    "cdn.cookielaw.org",
    "cookie-cdn.cookiepro.com",
    # Usercentrics. "Browser UI implementation": `https://web.cmp.usercentrics.eu/ui/loader.js` (V3);
    # "Migrate to the latest version": `https://app.usercentrics.eu/browser-ui/latest/loader.js` (V2).
    # https://usercentrics.com/docs/web/implementation/ui/
    # https://usercentrics.com/beta-docs/migrate-to-the-latest-version
    "web.cmp.usercentrics.eu",
    "app.usercentrics.eu",
    # TrustArc. "Deploying Script": the Content-Security-Policy rules allow `https://*.trustarc.com`.
    # https://trustarchelp.zendesk.com/hc/en-us/articles/34719133513747-Deploying-Script
    "trustarc.com",
    # Sourcepoint. "GDPR TCF implementation guide (web)": `https://cdn.privacy-mgmt.com/unified/wrapperMessagingWithoutDetection.js`.
    # https://docs.sourcepoint.com/hc/en-us/articles/4416092045587-GDPR-TCF-implementation-guide-web
    "cdn.privacy-mgmt.com",
    # Didomi. "Getting started" (web SDK): the SDK is at `https://sdk.privacy-center.org/` and calls `https://api.privacy-center.org/`.
    # https://developers.didomi.io/cmp/web-sdk/getting-started
    "sdk.privacy-center.org",
    "api.privacy-center.org",
    # iubenda. "How to Configure your Content Security Policy for iubenda": `*.iubenda.com`, "iubenda's domain and
    # subdomains"; its example loads `//cdn.iubenda.com/cs/iubenda_cs.js`.
    # https://www.iubenda.com/en/help/12260
    "iubenda.com",
    # Osano. "CMP JavaScript API": `https://cmp.osano.com/<CONFIG-PATH>/osano.js`.
    # https://developers.osano.com/cmp/javascript-api/developer-documentation-consent-javascript-api
    "cmp.osano.com",
    # Termly. "Auto Blocker implementation guide": `https://app.termly.io/resource-blocker/<website id>`.
    # https://support.termly.io/en/articles/7904630-auto-blocker-implementation-guide
    "app.termly.io",
    # CookieYes. "Content Security Policy": `cdn-cookieyes.com` in the directives, and `cdn.cookieyes.com` in the text.
    # https://www.cookieyes.com/documentation/content-security-policy/
    "cdn-cookieyes.com",
    "cdn.cookieyes.com",
    # consentmanager. "Content Security Policy (CSP)": `https://*.consentmanager.net`.
    # https://www.consentmanager.net/en/help/developer-reference/content-security-policy-csp/
    "consentmanager.net",
    # Civic Cookie Control. "Getting started": `https://cc.cdn.civiccomputing.com/9/cookieControl-9.x.min.js`.
    # https://cookiecontrol.com/docs/v9/getting-started
    "cc.cdn.civiccomputing.com",
    # CookieHub. "Content Security Policy": `cookiehub.net` and four names under it, and `cdn.cookiehub.eu`.
    # https://docs.cookiehub.com/advanced/csp
    "cookiehub.net",
    "cdn.cookiehub.eu",
    # Cookie Information. "Set up Content Security Policy for the consent popup": the two hosts below.
    # https://support.cookieinformation.com/en/articles/8282189-csp-implementation
    "policy.app.cookieinformation.com",
    "consent.app.cookieinformation.com",
)


def _plain(host: str) -> str:
    host = host.lower()
    return host[:-1] if host.endswith(".") else host


def _is_or_is_under(host: str, name: str) -> bool:
    return host == name or host.endswith("." + name)


def skipping(page_host: str, hosts: tuple[str, ...] = HOSTS) -> Callable[[str], bool]:
    """The door's question for one job: is this host one a notice comes from?

    Never the page that was asked for: an entry the named address's own host is, or is under, is left out for
    this job, so a consent service's own site converts."""
    page_host = _plain(page_host)
    kept = tuple(name for name in hosts if not _is_or_is_under(page_host, name))

    def skipped(host: str) -> bool:
        host = _plain(host)
        return any(_is_or_is_under(host, name) for name in kept)

    return skipped
