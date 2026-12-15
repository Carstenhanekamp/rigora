# 0051 Nieuw in Geheugen writes a numbered file with placeholders

Date: 2026-12-15

## Choice
*Nieuw* asks for the kind (decision or plan) and a title, and writes the next numbered file: a decision with *Choice* and *Options*, a plan with `status: draft` and `step: design`, each section holding the NOG INVULLEN placeholder. It is not committed (decision 0013). The numbering is the one `rigora_log_decision` uses: one higher than the highest number in the folder, and a second writer with the same number gives way.

The placeholder is on purpose: a decision that keeps it shows *reden ontbreekt* and becomes an issue (decision 0053), so a decision without its reason is not forgotten.

## Options
- Empty file with only a heading: nothing tells the user what is missing.
- The *Context/Decision* template of `rigora_log_decision`: that one is filled by an AI tool in one go; a person starting a decision first writes down the choice and the options.
- Ask for the whole decision in the dialog: a dialog is a poor editor; the Markdown editor is right there.
