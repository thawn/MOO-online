# Configuration file for Sphinx documentation builder.
# https://www.sphinx-doc.org/en/master/usage/configuration.html

project = "Master of Orion Online"
author = "Till Korten"
release = "0.1.0"
copyright = "2024, Till Korten"

# -- General configuration ---------------------------------------------------

extensions = [
    "myst_parser",
]

source_suffix = {
    ".rst": "restructuredtext",
    ".md": "markdown",
}

templates_path = ["_templates"]
exclude_patterns = ["_build", "Thumbs.db", ".DS_Store"]

# MyST options
myst_enable_extensions = [
    "colon_fence",   # ::: directive syntax
    "deflist",       # definition lists
    "tasklist",      # - [ ] task lists
]
myst_heading_anchors = 3

# Suppress false-positive cross-reference warnings from TypeDoc's <a id="...">
# anchor tags inside auto-generated Markdown tables.
suppress_warnings = ["myst.xref_missing"]

# -- HTML output -------------------------------------------------------------

html_theme = "furo"
html_static_path = ["_static"]
html_title = "Master of Orion Online"
html_short_title = "MOO-online"

html_theme_options = {
    "sidebar_hide_name": False,
    "navigation_with_keys": True,
}
