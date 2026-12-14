#!/usr/bin/env python3
"""Assemble the static site.

Each page body lives in src/pages/<name>.html and starts with a meta comment:
    <!--meta {"title": "History", "description": "...", "next": "house"} -->
Add "scripts": ["hub"] to load js/hub.js (the member tools) on that page.
The shared header, footer and page shell live in src/partials/.

    python3 build.py      # writes ./<name>.html for every page
"""
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"

# slug -> (nav label, file). Order here is the order in the nav.
PAGES = {
    "index": ("Home", "index.html"),
    "history": ("History", "history.html"),
    "125": ("125 Years", "125.html"),
    # "house": ("The House", "house.html"),  # hidden for now
    "dining": ("Dining", "dining.html"),
    "leadership": ("Leadership", "leadership.html"),
    # "faceboard": ("Faceboard", "faceboard.html"),  # hidden for now
    # "alumni": ("Alumni", "alumni.html"),  # hidden for now
    "members": ("Members", "members.html"),
    "join": ("Join Tower", "join.html"),
}
NAV = ["history", "125", "dining", "leadership", "members"]

SITE = "https://www.princetontowerclub.com/"

# Home page only: tells Google who the club is and which photo to use for the site
SCHEMA = """
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://www.princetontowerclub.com/#club",
        "name": "Princeton Tower Club",
        "alternateName": "Tower Club",
        "url": "https://www.princetontowerclub.com/",
        "logo": "https://www.princetontowerclub.com/images/icons/logo-512.png",
        "image": "https://www.princetontowerclub.com/images/share/tower-club-share.jpg",
        "foundingDate": "1902",
        "address": { "@type": "PostalAddress", "streetAddress": "13 Prospect Avenue", "addressLocality": "Princeton", "addressRegion": "NJ", "postalCode": "08540", "addressCountry": "US" },
        "sameAs": ["https://www.instagram.com/princetontowerclub/", "https://www.linkedin.com/company/princeton-tower-club/"]
      },
      { "@type": "WebSite", "name": "Princeton Tower Club", "url": "https://www.princetontowerclub.com/", "publisher": { "@id": "https://www.princetontowerclub.com/#club" } },
      {
        "@type": "WebPage",
        "url": "https://www.princetontowerclub.com/",
        "name": "Princeton Tower Club",
        "about": { "@id": "https://www.princetontowerclub.com/#club" },
        "primaryImageOfPage": { "@type": "ImageObject", "url": "https://www.princetontowerclub.com/images/share/tower-club-share.jpg", "width": 1200, "height": 630 },
        "image": ["https://www.princetontowerclub.com/images/share/tower-club-share.jpg", "https://www.princetontowerclub.com/images/share/tower-club-share-4x3.jpg"]
      }
    ]
  }
  </script>"""

META_RE = re.compile(r"^\s*<!--meta\s+(\{.*?\})\s*-->\s*", re.S)


def partial(name):
    return (SRC / "partials" / f"{name}.html").read_text()


def nav_links(active):
    out = []
    for slug in NAV:
        label, href = PAGES[slug]
        cls = ' class="is-active" aria-current="page"' if slug == active else ""
        dot = '<i class="nav__dot" aria-hidden="true"></i>' if slug == "125" else ""
        out.append(f'<a href="{href}"{cls} data-scramble>{label}{dot}</a>')
    return "\n      ".join(out)


def menu_links(active):
    out = []
    for i, slug in enumerate(["index", *NAV, "join"], 1):
        label, href = PAGES[slug]
        cls = ' class="is-active"' if slug == active else ""
        out.append(f'<a href="{href}"{cls}><i>{i:02d}</i>{label}</a>')
    return "\n    ".join(out)


def next_page(slug):
    if not slug:
        return ""
    label, href = PAGES[slug]
    return f"""
  <a class="next-page" href="{href}">
    <span class="next-page__eyebrow">Next page</span>
    <span class="next-page__title"><span>{label}</span><span class="next-page__arrow" aria-hidden="true">→</span></span>
  </a>"""


AVATAR_RE = re.compile(r'(<span class="roster__avatar" data-photo="([a-z0-9-]+)"[^>]*>)[^<]*(</span>)')


def with_officer_photos(html):
    # An officer's circle shows initials until images/officers/<first-last>.jpg (or .png/.webp) exists
    def swap(m):
        for ext in ("jpg", "jpeg", "png", "webp"):
            if (ROOT / "images" / "officers" / f"{m.group(2)}.{ext}").exists():
                return f'{m.group(1)}<img src="images/officers/{m.group(2)}.{ext}" alt="" loading="lazy" />{m.group(3)}'
        return m.group(0)

    return AVATAR_RE.sub(swap, html)


LI_RE = re.compile(r'<li data-reveal>(<span class="roster__idx">.*?</li>)', re.S)


def officers_for_search(html):
    # Leadership page: each officer gets an anchor (leadership.html#first-last), their name on their photo,
    # and a schema.org Person entry so Google can connect a search for their name with this page
    people = []

    def tag(m):
        li = m.group(1)
        name = re.search(r'class="roster__name">(.*?)</span>', li).group(1).strip()
        role = re.search(r'class="roster__role">(.*?)</span>', li).group(1).strip()
        slug = re.search(r'data-photo="([^"]+)"', li).group(1)
        img = re.search(r'<img src="(images/officers/[^"]+)"', li)
        person = {"@type": "Person", "name": name, "jobTitle": role, "url": f"{SITE}leadership.html#{slug}",
                  "memberOf": {"@id": f"{SITE}#club"}, "affiliation": {"@type": "CollegeOrUniversity", "name": "Princeton University"}}
        if img:
            person["image"] = SITE + img.group(1)
            li = li.replace(f'<img src="{img.group(1)}" alt=""', f'<img src="{img.group(1)}" alt="{name}"', 1)
        people.append(person)
        return f'<li id="{slug}" data-reveal>{li}'

    html = LI_RE.sub(tag, html)
    graph = [{"@type": "Organization", "@id": f"{SITE}#club", "name": "Princeton Tower Club", "url": SITE}, *people]
    ld = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)
    return html.replace("</head>", f'  <script type="application/ld+json">\n{ld}\n  </script>\n</head>', 1)


def asset_version():
    # Changes whenever the CSS or JS changes, so browsers fetch fresh copies instead of stale cached ones
    digest = hashlib.sha1()
    for path in sorted([*ROOT.glob("css/*.css"), *ROOT.glob("js/*.js")]):
        digest.update(path.read_bytes())
    return digest.hexdigest()[:10]


def build():
    version = asset_version()
    shell = partial("shell").replace("{{v}}", version)
    header, footer = partial("header"), partial("footer")
    for slug, (label, href) in PAGES.items():
        raw = (SRC / "pages" / href).read_text()
        m = META_RE.match(raw)
        meta = json.loads(m.group(1)) if m else {}
        body = raw[m.end():] if m else raw
        title = meta.get("title", label)
        page = (
            shell.replace("{{header}}", header)
            .replace("{{footer}}", footer)
            .replace("{{content}}", body.strip())
            .replace("{{next}}", next_page(meta.get("next")))
            .replace("{{scripts}}", "".join(f'\n  <script src="js/{name}.js?v={version}"></script>' for name in meta.get("scripts", [])))
            .replace("{{nav}}", nav_links(slug))
            .replace("{{menu}}", menu_links(slug))
            .replace("{{title}}", "Princeton Tower Club · Eating Club at Princeton University" if slug == "index" else f"{title} · Princeton Tower Club")
            .replace("{{description}}", meta.get("description", "Princeton Tower Club, 13 Prospect Avenue. Est. 1902."))
            .replace("{{url}}", SITE if slug == "index" else SITE + href)
            .replace("{{schema}}", SCHEMA if slug == "index" else "")
            .replace("{{slug}}", slug)
            .replace("{{label}}", label)
        )
        page = with_officer_photos(page)
        if slug == "leadership":
            page = officers_for_search(page)
        (ROOT / href).write_text(page)
        print(f"built {href}")
    # Sitemap and robots.txt so search engines find every page
    urls = "".join(f"  <url><loc>{SITE if s == 'index' else SITE + h}</loc></url>\n" for s, (_, h) in PAGES.items())
    (ROOT / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{urls}</urlset>\n')
    # (the old /coming-soon/ copy stays crawlable so Google can see its noindex tag and drop it)
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {SITE}sitemap.xml\n")


if __name__ == "__main__":
    build()
