---
name: latex-studio
description: Open and collaborate with the LaTeX Studio side-pane IDE for editing local LaTeX (.tex/.bib) projects, managing figure folders, and live-compiling PDFs with bidirectional SyncTeX. Activate when the user asks to open LaTeX Studio, preview/compile a local LaTeX paper in the chat side pane, or edit .tex files side-by-side like Overleaf.
---

# LaTeX Studio Side-Pane Skill

When the user wants to open the local Overleaf-style LaTeX editor and live PDF previewer inside the Antigravity side pane:

1. Surface the one-click side-pane pill so the user can open/toggle the panel immediately:
   ```markdown
   [LaTeX Studio](sidecar://latex-studio/latex_studio/)
   ```
2. If the sidecar has not been turned on yet, also provide the Customizations link `[LaTeX Studio](customization://latex-studio)` so the user can toggle the plugin/sidecar on.
3. Collaboration tip: `LaTeX Studio` automatically watches the active `.tex` and compiled `.pdf` timestamps every 2.5 seconds. Whenever you edit `.tex` files or run `latexmk -pdf -synctex=1` on behalf of the user, the open side pane refreshes automatically (or shows a safe reload banner if the user has unsaved edits).
