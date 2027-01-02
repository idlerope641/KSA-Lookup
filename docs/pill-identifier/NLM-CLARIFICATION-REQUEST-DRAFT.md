# Draft NLM clarification request — NOT SENT

Status: **Draft only. Do not send without owner approval.**
Prepared: 2027-01-02

To: NLM Customer Support / Pillbox and DailyMed data stewardship
Subject: Clarification of reuse rights for NLM Pillbox images and SPL/DailyMed product photographs

Hello NLM team,

CopHub is a public-safety lookup application that displays medication photograph references only when there is documented public-domain or compatible reuse permission. We are not redistributing image files: images are loaded directly from approved external hosts and we store only small JSON metadata.

We reviewed the archived NLM Pillbox data dictionary and final August 2020 archive:

- Socrata archived Pillbox dataset: https://datadiscovery.nlm.nih.gov/api/views/crzr-uvwg.json
- HHS Pillbox data dictionary: https://github.com/HHS/pillbox_docs/wiki/Pillbox-Engine-data-dictionary
- Final image archive: https://ftp.nlm.nih.gov/projects/pillbox/pillbox_production_images_full_202008.zip
- Archived Pillbox FAQ: https://web.archive.org/web/20200407074810/https://pillbox.nlm.nih.gov/statistics.html
- NLM Web Policies: https://www.nlm.nih.gov/web_policies.html

The data dictionary describes `image_source` as “the agency/program which took the picture of the pill,” and lists `pillbox_imprint`, `pillbox_color_text`, `pillbox_shape_text`, `pillbox_size`, and `pillbox_score` as NLM image corrections. The archived FAQ states that Pillbox images came either from pharmaceutical companies submitting to FDA or from NLM/VA pill photography programs, and that Pillbox “may only contain images that may be downloaded and freely used.”

We would be grateful for written clarification of four points:

1. For rows where `image_source=NLM`, were all such photographs created by federal NLM/VA employees as part of their official duties, or were any taken by contractors or other non-federal contributors? If contractors were involved, were their contributions assigned to the U.S. Government or dedicated to the public domain?
2. Does NLM confirm that `image_source=NLM` photographs are U.S. Government works not subject to copyright in the United States and may be displayed with acknowledgment of NLM (for example, “NLM Pillbox / National Library of Medicine — Public domain (U.S. Government work)”)?
3. For rows where `image_source=SPL`, what rights does NLM hold, and can NLM identify any SPL images that are explicitly public domain/CC0 or grant written permission for external display/embedding? If not, should requests go to each labeler?
4. Does NLM maintain an official stable external URL or mirror for individual Pillbox archive JPEGs, or endorse a particular long-term access location now that `pillbox.nlm.nih.gov` is retired? Third-party mirrors are operational risk, and CopHub does not host image files.

We are currently treating only `image_source=NLM` rows as public domain, excluding `image_source=SPL` rows and PKG placeholders, and displaying the historical-archive caveat:

“Historical reference photograph from the NLM Pillbox archive. Current product appearance may differ.”

Thank you for your help.

Sincerely,
[Owner name and contact details to be completed before sending]
