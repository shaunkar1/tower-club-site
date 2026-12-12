"""Builds the coming-soon page: inlines the crest so the page works at any address (and as 404.html)."""
import base64
from pathlib import Path

HERE = Path(__file__).parent
logo = "data:image/png;base64," + base64.b64encode((HERE.parent / "images" / "ptc-logo.png").read_bytes()).decode()
html = (HERE / "page.html").read_text().replace("{{LOGO}}", logo)
(HERE / "index.html").write_text(html)
print("wrote", HERE / "index.html")
