# Draft permission/clarification request — DailyMed SPLIMAGE and NLM photography program

Status: **Draft only. NOT SENT. Requires owner approval before sending.**
Prepared: 2027-01-02
Recipients identified from official DailyMed SPL Image Guidelines (verify current contacts before sending):
- splimage@nlm.nih.gov
- spl@fda.hhs.gov

Subject: Provenance and reuse/display permission for NLM-created SPLIMAGE files and DailyMed label media

Hello NLM/FDA teams,

CopHub displays medication reference photographs online only after an explicit user action. We do not host, proxy, cache or redistribute image files; only small JSON metadata is stored. We are auditing DailyMed label-media images for possible inclusion and want to respect image-level authorship and reuse terms.

We reviewed:
- DailyMed media API: https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}/media.json
- DailyMed SPL XML API: https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}.xml
- SPL Image Guidelines: https://dailymed.nlm.nih.gov/dailymed/splimage-guidelines.cfm
- Federal Register 2014-22308: https://www.federalregister.gov/documents/2014/09/19/2014-22308/call-for-participation-for-computational-photography-project-for-pill-identification-c3pi
- NLM Web Policies: https://www.nlm.nih.gov/web_policies.html

Federal Register 2014-22308 states that NLM/C3PI produced more than 2,000 SPLIMAGE files and made them available through an NLM portal for inclusion in SPL submissions. However, the DailyMed media API and SPL XML describe the image subject in observationMedia text but do not expose an author field, an NLM-created flag, or a per-image reuse license. Our audit found:
- 48,103 searchable records with label-media metadata and 249,622 media references (68,377 unique references);
- 3,790 candidate DailyMed labels fetched (3,737 parsed OK) with SPL observationMedia descriptions;
- no DailyMed image is approved or displayed because we cannot distinguish NLM-created federal works from labeler/manufacturer-submitted copyrighted photographs or confirm external-display permission.

Please clarify:
1. Is there an official manifest, identifier, filename pattern, EXIF/metadata field, or API field that identifies SPLIMAGE files created by NLM/C3PI (or other federal employees) versus files submitted by labelers/manufacturers?
2. For NLM-created SPLIMAGE files that were submitted by labelers into DailyMed, does NLM confirm they are U.S. Government works not subject to U.S. copyright, and permit external on-demand display with attribution to NLM?
3. Does NLM/FDA permit third-party applications to display DailyMed image.cfm URLs directly (remote embedding/hotlinking) for public-safety identification, with or without a license agreement? If not, what written permission or terms are required?
4. If permission depends on the submitting labeler, can NLM/FDA provide a list of image rights holders or a process for requesting permission for specific SET IDs/media filenames?
5. Does NLM/FDA have an official stable external URL or mirror policy for SPLIMAGE files, or an official contact for higher-resolution source images?

Until we receive written clarification, CopHub will continue to exclude all DailyMed images from public display while keeping the audit metadata for a future cleared subset.

Thank you,
[Owner name, organization, contact details to complete before sending]
