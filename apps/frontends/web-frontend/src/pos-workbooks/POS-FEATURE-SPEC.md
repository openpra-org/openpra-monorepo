# POS Workbook: Feature Spec

The Plant Operating States (POS) workbook holds the operating states of the plant, the hours of each state and the plant condition in each state.
A field stays in POS only when a later workbook, the report or a calculation of POS uses it.

The data contract is `apps/interfaces/mef-types/pos/plant-operating-state-analysis.ts`.

## Steps

| Step | Cards | Data |
| --- | --- | --- |
| 01 Scope | Sources, Plant, Sources of radioactive material | `linkedWorkbooks.DA`, `metadata.plantIdentity`, `radioactiveMaterialSources` |
| 02 States | Operating states, Decay heat curve, Assumptions | `plantOperatingStates`, `screeningRecords`, `decayHeatCurve`, `preOperationalAssumptions` |
| 03 Durations | Outage types, Hours of each state | `outageTypes`, `restOfYearStateId` |
| 04 Uncertainty | Uncertain inputs, Range of each state, Effect on the risk | `uncertainInputs` |
| 05 Draft | Report, documents and submission for review | `documentation`, `plantStage`, `documentEvidences` |
| 06 Review | Workbook roster, All review comments, Signature of the reviewer | `internalReviewComments`, `workflowState`, backend records |
| 07 Approval | State of the workflow, What is being attested, Signatures, After the approval | `workflowState`, `version`, backend records |

## Row numbers

- Each table with rows that the user adds shows the number of the row in its first column, left of "Kept".
- The number is the place of the row in the full list, so page 2 starts with 11, and a removal moves the later numbers up.
- A state keeps its number of "Operating states" in "Hours of each state" and in "Range of each state".
- "Range of each state" has no row for an excluded state, so its numbers can have gaps.
- The panel names an entry without a name by the same number, for example "state 4".
- The number is not saved.

## Step 03 calculations

- An outage type has a number of outages per year and the hours of each state in one outage.
- Hours per year of a state = sum over the kept outage types of outages per year × hours per outage.
- Entries per year of a state = sum of the outages per year of the kept outage types that have hours in the state.
- The rest of the year goes to one state: 8,760 h minus the hours per year of all outage types, kept and excluded.
- The results go to `meanDurationHours` and `meanEntryFrequency` of each state, because the later workbooks read these fields.
- A negative rest of the year shows in red and is saved as 0 h.

## Step 04 calculations

- An uncertain input is a number of Steps 01 to 03: thermal power, decay heat factor, hours after shutdown, decay heat, outages per year, hours per outage or hours of a state.
- The first three inputs apply when the decay heat is calculated, and the typed decay heat applies when it is typed.
- The mean is the value of the earlier step, and only the distribution and its parameter are typed and saved.
- An input has a normal distribution cut at 0, a lognormal, a gamma or a maximum entropy distribution.
- PRAXIS calculates the 5th and the 95th percentile of each input and of each result.
- Hours per year of a state = outages per year × hours per outage × share of the state, and a state with its own range does not follow the range of the outage.
- Decay heat of a state = thermal power × factor × share of the decay heat curve at the hours after shutdown.
- One product is an exact law, and a sum uses 10,000 Latin hypercube samples with a fixed seed.
- Each input is one shared parameter of the samples, so the same data always gives the same percentiles.
- The rest of the year is 8,760 h minus the hours of all outage types, and it has a range when one of these outage types has a range.
- Only an input with a parameter that fits its mean counts.
- The effect of the ranges on the risk is not supported yet.

## Step 05 evidences in documents

- The "Upload" button shows only to a person who can edit the draft.
- "Edit" opens an uploaded PDF or image, and a drag on the page marks an evidence.
- An evidence has a number, a page, a region and the inputs of Steps 01 to 04 that it supports.
- The region is a fraction of the page, so it fits each zoom and each screen.
- The page is the page of the file, not the number that is printed on it.
- "Download marked pages" makes a file that has only the pages with evidences.
- For an operational plant, POS-A4 needs an evidence for an input of Step 02, and POS-C5 needs an evidence for an input of Step 03.
- The removal of a document also removes its evidences.

## Step 06 review

- The top card shows the state of the workflow and the number of open comments.
- A comment has a text, a severity and one requirement of the standard, or "General".
- The comment panel of a step shows the comments of this step, and it offers only the requirements of this step for the plant stage.
- The preparer writes the resolution of each open comment with "Edit", and only a reviewer or the approver marks a comment as resolved or opens it again.
- A resolution does not change when its comment is resolved or the workbook is approved.
- POS-A10 is met when the scope has only internal events, or when it has a comment and all its comments are resolved.
- A reviewer signs in Step 06 after all their own comments are resolved.
- The preparer sends the workbook to the approver in Step 06 after all reviewers signed.
- The comments are saved one after the other through the review routes, not through `mefPatch`.

## Step 07 approval

- One card shows the state of the workflow and the person who must sign next.
- The approver signs first, then the preparers sign, and the last signature approves the workbook and locks it.
- The card of the approved workbook has the "New revision" button for a preparer or a co-preparer.
- A new revision gets the next version number, goes back to the draft and loses the signatures and the linked revisions, and the comments stay.
- No copy of the approved version is kept yet.
- Peer review, audit and configuration control are not supported yet.

## Conformance

- A row of the panel is one check of the data, and it lists each requirement that needs this check.
- An open row is an order that names the entry and its problem, for example "Enter the name of state 4".
- A click on a row opens the step, the page of the table and the field where the person can solve it.
- A check that needs a missing first entry waits, so an empty workbook shows only the first entries to add.
- One value that two checks need shows as one row.
- A requirement is met when all its checks are met.
- The requirements of the other plant stage are in one row, "Not applicable".

## Outage types from DA

- An outage type is typed or comes from the outages of the linked DA workbook.
- DA gives the name, the outages per year and the hours of its states, and the other states keep their typed hours.
- The page reads the DA values live, and it saves the calculated values again only when they change.
- When the DA link goes, the values stay as typed values.

## Workbooks from before the outage types

- A workbook without `outageTypes` shows outage types that come from the saved hours, the saved entries and the old plant evolutions of its states.
- It keeps its saved hours until the first edit of an outage type.

## Rules for editors

- Each editor is controlled and saves through `mefPatch`.
- A calculated value is never typed.
- The conformance panel, Step 05, Step 07 and the report read the rules in `posConformance.ts`.
- `posPlaces.ts` holds the names of the cards and of the fields that the links of the panel find on the page.

## Sources

NUREG/CR-6144 (Surry LPSD, Vols. 1 & 6), NUREG/CR-7265 Vol. 1 (PIRT), OSTI/INL
974755 (SPAR BWR shutdown), PSAM12 paper 45, ASME/ANS RA-S-1.4-2021 (HLR-POS-A/B/C,
SR POS-A1/A3/B3 verified via ADAMS ML25211A351), Westinghouse LPSD PRA data sheet.
