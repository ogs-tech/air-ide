# Instruction rows in Customizações — design (small change)

## Intent
In the Customizações tree, the "Instruções" rows of a multi-folder workspace are three near-identical lines ("Instruções", "Instruções · ui-marketplace", "Instruções · core-servi…"). Nothing says which one is workspace-wide and which belongs to a folder, and the folder name gets truncated by the detected file name. Make each level readable at a glance in the three scenarios: Global (Início), workspace with one folder, workspace with several folders.

## Goals / non-goals
- Goals: truthful, distinguishable labels per level; the folder name is never the part that truncates.
- Non-goals: no change to storage, IPC, `Instruction` entity or sync; no new grouping/nesting of rows (options B and C were rejected); no change to non-instruction groups.
- Anti-goal: a label that implies a scope the row does not have.

## Approaches
- **A · flat, relabeled (chosen):** keep the flat list, change labels and icons only. Smallest change.
- B · "Instruções" group header with children: rejected, extra level and click.
- C · workspace row as parent of folder rows: rejected by the user in favor of A.

## Design (approach A)
- Source: `instructionCandidates` in `src/renderer/lib/customization-tree.ts`; rendering in `CustomizationsList.tsx` (`instructionRow`) and `InstructionTreeRow.tsx`.
- **Global (Início):** label "Instruções globais" (was "Instruções").
- **Workspace, one folder:** one row "Instruções"; no folder rows (unchanged behavior).
- **Workspace, several folders:** the workspace-wide row is labeled "Instruções do workspace"; each folder row is labeled with the folder alias (`folderAliases`) and uses the folder glyph instead of `ScrollText`, replacing "Instruções · alias".
- **Trailing slot:** the file name (mono) is the shrinking element (ellipsis); the label keeps its width. A folder with no saved instruction but a detected file shows an "Importar" chip in place of the file name (the row menu keeps the same action).
- Extra workspace instructions keep showing their own name; test ids stay as they are.

## My calls (not discussed — please check)
- The personal instruction row inside a workspace stays where it is today (listed after the workspace rows, read-only), only relabeled "Instruções globais". Mockup 1 showed it moving into the Global group; that is a bigger change and is out of this scope.
- "Criar" inline on empty rows is dropped; the "+" menu and clicking the muted row already create one.

## Left to the builder
Exact trailing-slot widths, the folder glyph (lucide `Folder`), search haystack for the new labels, and updating the renderer tests/e2e that assert the old labels.
