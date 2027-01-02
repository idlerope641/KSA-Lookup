// Build the comprehensive federal photograph provenance/coverage audit report
// from the shipped catalog, archive duplicate discovery report, DailyMed audit,
// appearance coverage, LE coverage and perceptual candidate audit. Metadata only.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
const OUT = path.join(ROOT, 'data/pill-identifier/photo-federal-provenance-audit.json')
const catalog = readJson('public/pill-identifier/photos/catalog.json')
const manifest = readJson('public/pill-identifier/manifest.json')
const spl = readJson('data/pill-identifier/photo-pillbox-spl-duplicates-report.json')
const dailyMed = readJson('data/pill-identifier/photo-dailymed-audit.json')
const appearance = readJson('data/pill-identifier/photo-appearance-coverage.json')
const le = readJson('data/pill-identifier/photo-le-coverage-report.json')
const perceptual = readJson('data/pill-identifier/photo-federal-perceptual-audit.json')
const maintenance = readJson('data/pill-identifier/photo-maintenance.json')

const direct = catalog.photos.filter((p) => p.provenance?.origin === 'nlm_pillbox_exact_sha256_duplicate_in_spl')
const exactAssociations = catalog.associations.filter((a) => a.relationship?.type === 'pillbox_exact_sha256_identical_spl_submission')
const baseline = spl.archiveCountsBefore
const final = {
  searchableRecords: catalog.stats.searchableRecords,
  uniqueApprovedPhotographs: catalog.photos.length,
  approvedRepackagedAssociations: catalog.stats.approvedRepackagedAssociations,
  approvedExactDuplicateAssociations: catalog.stats.approvedExactDuplicateAssociations,
  approvedAssociationsTotal: catalog.stats.approvedAssociationsTotal,
  recordsWithApprovedVerifiedPhotograph: catalog.stats.recordsWithApprovedVerifiedPhotograph,
  recordsWithoutApprovedPhotograph: catalog.stats.recordsWithoutApprovedPhotograph,
  coveragePctOfSearchableRecords: catalog.stats.coveragePctOfSearchableRecords,
  approvedPhotoReferences: catalog.stats.approvedPhotoReferences,
  approvedPhotoViews: catalog.stats.approvedPhotoViews,
  sourcePhotographsReused: catalog.stats.sourcePhotographsReused,
  uniquePhysicalAppearances: appearance.dataset.uniquePhysicalAppearances,
  appearancesCovered: appearance.dataset.appearancesCovered,
  appearancesUncovered: appearance.dataset.appearancesUncovered,
  appearanceCoveragePct: appearance.dataset.appearanceCoveragePct,
  photoFilesStored: 0,
  addedRecurringCostUsd: 0,
}

const report = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  status: 'federal_photograph_provenance_audit_complete_exact_nlm_duplicates_integrated',
  baseline: { ...baseline, recordsWithoutApprovedPhotograph: 48103 - baseline.coveredRecords, uniqueApprovedPhotographs: baseline.uniqueApprovedPhotographs, approvedRepackagedAssociations: baseline.approvedRepackagedAssociations, approvedAssociationsTotal: baseline.approvedAssociationsTotal, approvedPhotoReferences: baseline.coveredRecords, photoFilesStored: 0, addedRecurringCostUsd: 0 },
  final,
  change: {
    uniqueApprovedPhotographsAdded: final.uniqueApprovedPhotographs - baseline.uniqueApprovedPhotographs,
    exactDuplicateAssociationsAdded: final.approvedExactDuplicateAssociations,
    totalAssociationsAdded: final.approvedAssociationsTotal - baseline.approvedAssociationsTotal,
    totalPhotoReferencesAdded: final.approvedPhotoReferences - baseline.coveredRecords,
    newlyCoveredMedicationRecords: final.recordsWithApprovedVerifiedPhotograph - baseline.coveredRecords,
    coveragePercentagePointChange: Math.round((final.coveragePctOfSearchableRecords - baseline.coveragePctOfSearchableRecords) * 10000) / 10000,
    appearanceCoveragePercentagePointChange: Math.round((final.appearanceCoveragePct - 10.75) * 10000) / 10000,
    controlledSubstanceCoverageChange: 0,
  },
  federalPrograms: {
    pillbox2011: {
      citation: '76 FR 29773-29775 (May 23, 2011), FR Doc. 2011-12629, "Call for Participation in Pillbox Patient-Safety Initiative"',
      sourceUrl: 'https://www.govinfo.gov/content/pkg/FR-2011-05-23/pdf/2011-12629.pdf',
      verifiedAt: '2027-01-02',
      findings: [
        'NLM, working with FDA, set up a photography laboratory at an FDA facility in Rockville, Maryland for standardized visible-spectrum images of solid oral dosage form medications.',
        'NLM produced standardized images for approximately 1,000 demonstration medications and provided image files at no cost to manufacturers/repackagers/private-label distributors who submitted product samples, for voluntary inclusion in SPL submissions as SPLIMAGE.',
        'The facility was DEA-registered; no physical or chemical tests were performed; samples were destroyed after imaging.',
        'The 2011 notice describes the production Pillbox version as containing images verified by manufacturers; the demonstration/beta Pillbox was to be taken offline for agency research and development.',
      ],
    },
    c3pi2014: {
      citation: '79 FR (Sept. 19, 2014), FR Doc. 2014-22308, "Call for Participation for Computational Photography Project for Pill Identification (C3PI)"',
      sourceUrl: 'https://public-inspection.federalregister.gov/2014-22308.pdf',
      verifiedAt: '2027-01-02',
      findings: [
        'NLM reported more than 2,000 validated high-quality pill images and more than 2,000 SPLIMAGE files made available through the NLM SPLimage.nlm.nih.gov portal for inclusion in FDA SPL submissions.',
        'NLM assisted FDA in developing the SPLIMAGE file specification published in 2012.',
        'C3PI was led by NLM Office of High Performance Computing and Communications, Lister Hill National Center for Biomedical Communications; participants submitted prescription solid oral dosage forms to NLM for imaging.',
        'The 2014 notice superseded the prior 2011 imaging instructions.',
      ],
    },
    whoCreatedPhotographs: 'NLM-created rows (Pillbox image_source=NLM) were photographed by the federal NLM/FDA Pillbox/C3PI laboratory program; SPL rows are labeler/manufacturer-submitted images; PKG rows are packaging placeholders. Public documentation does not identify individual photographers or distinguish federal employees from contractors.',
    contractorOwnership: 'Public notices state the laboratory was operated by NLM in collaboration with FDA but do not publish photographer names, employment status, or contractor copyright assignments. 17 U.S.C. §105 places federal-employee works outside U.S. copyright, but contractor-created works may retain copyright unless assigned. No contractor assignment evidence was located; NLM clarification inquiry is already pending (not duplicated).',
    governmentVsManufacturer: 'Pillbox image_source distinguishes NLM-created (7,713 rows / 7,623 unique images) from SPL-submitted (1,804 rows / 1,167 unique images) and PKG placeholders (262 rows / 1 image). Some SPL-submitted files are exact SHA-256 duplicates of NLM-created files; exact archive hashing identifies those copies without relying on filename or perceptual similarity.',
    manufacturersSubmittedGovernmentPhotos: true,
    provenanceIdentifiersSurviving: ['Pillbox Socrata: product_code/NDC, splimage filename, setid, author, image_source, effective_time, version_number, archive hash manifest SHA-256/CRC32/Git SHA-1', 'DailyMed media API: setid, media name, media URL; no author/license field', 'Exact SHA-256/byte-size archive manifest bridges Pillbox NLM and SPL files and current DailyMed-hosted copies'],
  },
  archivesInspected: [
    { id: 'nlm_pillbox_socrata', name: 'NLM Pillbox archived data (Socrata crzr-uvwg)', sourceUrl: 'https://datadiscovery.nlm.nih.gov/resource/crzr-uvwg.json', rowsWithImage: 9779, inspected: true, note: 'Fetched/cached all has_image=True rows; source counts NLM 7,713, SPL 1,804, PKG 262.' },
    { id: 'nlm_pillbox_2020_zip', name: 'NLM Pillbox final archive (pillbox_production_images_full_202008.zip)', sourceUrl: 'https://ftp.nlm.nih.gov/projects/pillbox/pillbox_production_images_full_202008.zip', bytes: 1086480436, images: 8693, inspected: true, note: 'Full central-directory hash manifest verified previously (SHA-256/CRC32/Git blob SHA-1); raw mirror bytes re-verified for all 24 new candidate files (0 mismatches).' },
    { id: 'github_nlm_pillbox_mirror', name: 'usarid/nlm-pillbox-images external mirror @ e7e723f541bb967a85e056237907ca68151d5269', images: 8693, inspected: true, note: 'Existing approved remote host; exact filenames/bytes verified against official archive.' },
    { id: 'dailymed', name: 'DailyMed SPL media API/SPL XML', sourceUrl: 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}/media.json', inspected: true, datasetRecordsWithMediaMetadata: dailyMed.funnel.recordsWithLabelMediaMetadata, totalMediaRefs: dailyMed.funnel.totalMediaReferences, uniqueMediaRefs: dailyMed.funnel.uniqueMediaReferences, totalSetIds: dailyMed.funnel.uniqueDailyMedSetIds, priorCandidateSetsFetched: dailyMed.funnel.candidateFilenameSetIds, priorSetsParsedOk: dailyMed.funnel.evidenceSetsOk, candidatePillRecords: dailyMed.funnel.pillPhotographCandidateRecords, unknownVisualReviewRecords: dailyMed.funnel.unknownRequiresVisualReviewRecords, providerStatus: 'locked_unresolved_contributor_permissions', note: 'Current media for the 22 sets / 26 candidate records were fetched transiently; 120 media files hashed; 13 exact current-host archive matches found; no DailyMed images approved or stored.' },
    { id: 'c3pi_rximage', name: 'NLM Computational Photography Project for Pill Identification (C3PI) / RxIMAGE archived data', sourceUrl: 'https://datadiscovery.nlm.nih.gov/Chemicals-and-Drugs/Computational-Photography-Project-for-Pill-Identif/5jdf-gdqh', datasetArchiveUrl: 'https://data.lhncbc.nlm.nih.gov/public/Pills/rximage.zip', archiveBytes: 7344200543, zipEntries: 48328, images: 48312, originalImages: 8784, galleryResizedCopies: 39528, uniqueOriginalBasenames: 8784, pillboxBasenameOverlap: 871, pillboxCrcOverlap: 769, sampleDataZipBytes: 517235426, inspected: 'central-directory metadata via HTTP range only; full 6.8 GB archive not downloaded', terms: 'C3PI Data Discovery description states: "Images and metadata are for research and development purposes only." Project sunset 2018.', approved: false, note: 'Research-only terms prohibit incorporation/redistribution; overlap with Pillbox confirms NLM image reuse but adds no reusable photographs beyond Pillbox.' },
    { id: 'splimage_portal', name: 'NLM SPLimage.nlm.nih.gov portal (retired)', inspected: true, note: 'No stable public individual image portal located; historical old DailyMed filenames tested returned empty/non-image responses; archival hash-identical copies remain recoverable through the final NLM Pillbox archive and current DailyMed for a subset.' },
    { id: 'va_photography', name: 'Department of Veterans Affairs pill photography program', inspected: true, note: 'Archived Pillbox FAQ references NLM/VA pill photography programs, but Pillbox archive image_source rows contain 0 VA-coded rows (NLM/SPL/PKG only); no separate VA public pill image repository located.' },
    { id: 'fda_website', name: 'FDA website image collections / policies', sourceUrl: 'https://www.fda.gov/about-fda/about-website/website-policies', inspected: true, note: 'FDA website content generally public domain unless otherwise noted, but DailyMed SPLIMAGE files are labeler-submitted and SPL Image Guidelines provide no reuse license. FDA general website images are not product-level pill photo records.' },
  ],
  nlmPillboxDuplicateAnalysis: {
    schema: spl.schema, matchMethod: spl.matchMethod,
    sources: spl.sources, funnel: spl.funnel,
    groups: spl.groups.map((g) => ({ sha256: g.sha256, nlmCreatedFile: g.nlmCreatedFile, archiveBytes: g.archiveBytes, existingPhotoId: g.existingPhotoId, canonicalPhotoId: g.canonicalPhotoId, canonicalProductNdc: g.canonicalProductNdc, targetNdcs: g.targets.map((t) => t.recordNdc), nlmSourceNdcs: g.nlmRows.map((r) => r.product_code) })),
    failures: spl.failures,
    rawMirrorVerification: { verified: spl.rawMirrorVerification.length, mismatches: spl.rawMirrorVerification.filter((r) => !r.ok).length },
  },
  exactNewPhotographs: direct.map((p) => ({ id: p.id, productNdc: p.productNdc, name: p.name, labelerName: p.labelerName, provenance: p.provenance, viewUrl: p.views[0]?.url, archiveDate: p.archiveDate })),
  exactNewAssociations: exactAssociations.map((a) => ({ id: a.id, photoId: a.photoId, productNdc: a.productNdc, sourceProductNdc: a.sourceProductNdc, labelerName: a.labelerName, relationship: a.relationship, matchMethod: a.matchMethod })),
  fingerprintMatching: {
    methodsImplemented: ['Exact SHA-256 archive manifest match', 'Exact byte-size check', 'CRC32/Git blob SHA-1 archive verification', 'Raw mirror byte SHA-256 re-verification in memory', 'Current DailyMed media SHA-256 exact hash', 'Metadata filename correlation (SPL filename / NLM filename / DailyMed media name)', 'Average-hash + difference-hash + DCT perceptual hash for investigation candidates only'],
    perceptualAudit: { checkedDailyMedMediaFiles: perceptual.checked, exactArchiveMatches: perceptual.exact, perceptualCandidatesOnly: perceptual.perceptualCandidatesOnly, approvedByPerceptualSimilarity: 0, candidates: perceptual.results.filter((r) => r.perceptualCandidate).map((r) => ({ recordNdc: r.recordNdc, brand: r.brand, setId: r.setId, mediaName: r.mediaName, againstNlmFile: r.againstNlmFile, distances: r.distances, decision: 'rejected_cross_strength_lookalike_not_identical' })), note: 'Perceptual similarities were generated only as investigation candidates (for example lisinopril 10 mg vs 20 mg lookalikes) and were not approved.' },
    dailyMedCurrentExactHashCheck: spl.dailyMedCurrentMedia ? { setsChecked: spl.dailyMedCurrentMedia.setsChecked, mediaRefsListed: spl.dailyMedCurrentMedia.mediaRefsListed, mediaFilesDownloadedTransiently: spl.dailyMedCurrentMedia.mediaFilesDownloadedForHashCheck, recordsChecked: spl.dailyMedCurrentMedia.recordsChecked, recordsWithExactCurrentArchiveMedia: spl.dailyMedCurrentMedia.recordsWithExactCurrentArchiveMedia, exactMediaMatches: spl.dailyMedCurrentMedia.exactMediaMatches } : null,
  },
  copyrightClassification: {
    verifiedUsGovernmentPublicDomain: ['NLM Pillbox image_source=NLM photographs (existing approved policy)', 'Exact SHA-256/byte-size copies of those NLM-created files submitted in labeler SPLs (this audit; 9 new direct photos + 17 associations)'],
    explicitCommerciallyReusableLicense: ['CC BY 4.0 Generic Colombian Pharmaceutical Pills (0 photos approved due identity/imprint verification failure)'],
    governmentOriginUnresolvedAuthorship: ['C3PI/RxIMAGE archive (research-only terms; 0 approved)', 'General federal contractor-created photographs without assignment evidence'],
    manufacturerCreatedUnresolvedRights: ['SPL-submitted and DailyMed labeler photographs that are not exact byte duplicates of an NLM-created file (remained excluded; provider locked)'],
    researchOnly: ['C3PI/RxIMAGE 6.8 GB reference archive and 493 MB sample archive (research and development only)'],
    prohibitedCommercialReuse: ['Commercial identification sites and commercial photo collections (not used)'],
    evidenceRegister: [
      { source: 'Federal Register 2011-12629', url: 'https://www.govinfo.gov/content/pkg/FR-2011-05-23/pdf/2011-12629.pdf', verifiedAt: '2027-01-02', finding: 'NLM/FDA Rockville photography laboratory; NLM provided images to manufacturers for voluntary SPLIMAGE submission.' },
      { source: 'Federal Register 2014-22308', url: 'https://public-inspection.federalregister.gov/2014-22308.pdf', verifiedAt: '2027-01-02', finding: 'C3PI >2,000 validated images and >2,000 SPLIMAGE files via NLM portal; supersedes 2011 notice.' },
      { source: 'NLM Web Policies', url: 'https://www.nlm.nih.gov/web_policies.html', verifiedAt: '2027-01-02', finding: 'U.S. government works are not subject to U.S. copyright, but contributed/licensed photographs may be copyrighted; permission may be required.' },
      { source: 'NLM Terms and Conditions', url: 'https://www.nlm.nih.gov/databases/download/terms_and_conditions.html', verifiedAt: '2027-01-02', finding: 'Acknowledge NLM, no endorsement, no legal advice regarding copyright.' },
      { source: 'FDA Website Policies', url: 'https://www.fda.gov/about-fda/about-website/website-policies', verifiedAt: '2027-01-02', finding: 'FDA website contents generally not copyrighted unless otherwise noted; third-party/contributed content caveats apply.' },
      { source: 'C3PI Data Discovery archived data', url: 'https://datadiscovery.nlm.nih.gov/Chemicals-and-Drugs/Computational-Photography-Project-for-Pill-Identif/5jdf-gdqh', verifiedAt: '2027-01-02', finding: 'Images and metadata are for research and development purposes only; sunset 2018.' },
      { source: '17 U.S.C. §105', url: 'https://www.law.cornell.edu/uscode/text/17/105', verifiedAt: '2027-01-02', finding: 'Copyright protection under title 17 is not available for any work of the United States Government, but the U.S. Government is not precluded from receiving/ holding copyrights transferred to it by assignment or bequest.' },
    ],
  },
  dailyMedInventory: {
    source: 'public/pill-identifier/manifest.json and data/pill-identifier/photo-dailymed-audit.json (current dataset)',
    searchableRecordsAudited: dailyMed.funnel.searchableRecordsAudited,
    recordsWithLabelMediaMetadata: dailyMed.funnel.recordsWithLabelMediaMetadata,
    totalMediaReferences: dailyMed.funnel.totalMediaReferences,
    uniqueMediaReferences: catalog.stats.uniqueLabelMediaReferences, uniqueSetMediaReferences: dailyMed.funnel.uniqueSetMediaReferences,
    uniqueDailyMedSetIds: dailyMed.funnel.uniqueDailyMedSetIds,
    candidateFilenameSetsFetched: dailyMed.funnel.candidateFilenameSetIds,
    evidenceSetsParsedOk: dailyMed.funnel.evidenceSetsOk,
    categoryCountsByUniqueRecord: dailyMed.funnel.categoryCountsByUniqueRecord,
    pillPhotographCandidateRecords: dailyMed.funnel.pillPhotographCandidateRecords,
    unknownRequiresVisualReviewRecords: dailyMed.funnel.unknownRequiresVisualReviewRecords,
    approvedDailyMedAssociations: 0,
    note: 'Prior audit fetched SPL observationMedia metadata for filename-candidate sets; this audit additionally fetched current media for the 22 sets containing exact NLM archive duplicate candidates, hashed 120 media files transiently, and found 13 exact current-host copies of the same NLM archive image. DailyMed provider remains locked due unresolved contributor/display permissions.',
  },
  coverageReport: {
    federalScheduleCoverage: le.scheduleCoverage.filter((s) => /^Federal/.test(s.label)).map((s) => ({ label: s.label, approvedPhotographs: s.approvedPhotographs, coveragePct: s.coveragePct })),
    kansasScheduleCoverage: le.scheduleCoverage.filter((s) => /^Kansas/.test(s.label)).map((s) => ({ label: s.label, approvedPhotographs: s.approvedPhotographs, coveragePct: s.coveragePct })),
    noncontrolledPrescription: le.scheduleCoverage.find((s) => /Noncontrolled/.test(s.label)) || null,
    otc: le.scheduleCoverage.find((s) => /Over-the-counter/.test(s.label)) || null,
    medicationFamilies: le.medications.filter((m) => ['oxycodone', 'hydrocodone', 'alprazolam', 'clonazepam', 'diazepam', 'amphetamine', 'methamphetamine', 'morphine', 'tramadol', 'buprenorphine', 'codeine', 'hydromorphone', 'metronidazole'].includes(m.id)).map((m) => ({ id: m.id, label: m.label, searchableOralTabletCapsuleRecords: m.oralTabletCapsuleSearchableRecords, approvedPhotographsOralTabletCapsule: m.approvedPhotographsOralTabletCapsule, coveragePctOralTabletCapsule: m.coveragePctOralTabletCapsule, sharedVerifiedPhotoAssociations: m.sharedVerifiedPhotoAssociations })),
    case851: appearance.specificCase,
    remainingUncoveredMedicationRecords: final.recordsWithoutApprovedPhotograph,
    remainingUncoveredAppearances: final.appearancesUncovered,
    milestones: { target7500: false, target10000: false, target15000: false, target20000: false, note: 'No milestones reached; strict accuracy maintained. Additional exact NLM duplicate recovery yielded +26 covered records.' },
  },
  hostingAndArchitecture: {
    provider: 'github_nlm_pillbox (existing approved external mirror)',
    newHostsAdded: 0,
    photoFilesStoredInRepoOrDeployment: 0,
    serviceWorkerCachesPhotographs: false,
    offlinePhotoBehavior: 'unchanged: online-only, explicit user action, no preload/cache/proxy',
    officialDailyMedHosting: 'Current DailyMed exact-image URLs exist for 13/26 candidates, but DailyMed provider remains locked pending permission; mirror used via existing approved provider.',
    c3piTerms: 'research and development purposes only - excluded',
    addedRecurringCostUsd: 0,
    catalogMetadataBytes: maintenance.catalogMetadataBytes,
  },
  remainingLimitations: [
    'Contractor/federal-employee authorship and per-image copyright status for the general Pillbox/C3PI program remain unconfirmed in public documents; written NLM clarification is pending (inquiry already sent; not duplicated).',
    'Only exact SHA-256/byte-size duplicates of NLM-created files are approved from SPL submissions; all other labeler/DailyMed/C3PI images remain excluded.',
    'Current DailyMed API exposes no author/license field; exact hashing provided provenance evidence only for 13 current media copies in 22 candidate sets.',
    'C3PI 6.8 GB archive is under research-only terms and was inspected via central-directory metadata only; not downloaded or integrated.',
    'No controlled-substance coverage improvement was possible from the exact NLM duplicate recovery; all 26 newly covered records are non-controlled prescription products.',
    'Physical-device/independent pharmacy review not performed; photograph display remains preliminary visual reference only, never chemical confirmation.',
  ],
  files: {
    duplicateDiscoveryScript: 'scripts/pill/photos/discover-pillbox-spl-duplicates.mjs',
    duplicateReport: 'data/pill-identifier/photo-pillbox-spl-duplicates-report.json',
    exactAssociations: 'data/pill-identifier/photo-spl-duplicate-associations.json',
    sourceMetadata: 'data/pill-identifier/photo-catalog-source.json',
    catalog: 'public/pill-identifier/photos/catalog.json',
    maintenance: 'data/pill-identifier/photo-maintenance.json',
    appearanceCoverage: 'data/pill-identifier/photo-appearance-coverage.json',
    leCoverage: 'data/pill-identifier/photo-le-coverage-report.json',
    perceptualAudit: 'data/pill-identifier/photo-federal-perceptual-audit.json',
    documentation: 'docs/pill-identifier/PHOTO-FEDERAL-PROVENANCE.md',
  },
}

const tmp = `${OUT}.tmp-${process.pid}-${Date.now()}`
fs.writeFileSync(tmp, JSON.stringify(report, null, 2) + '\n', 'utf8')
fs.renameSync(tmp, OUT)
console.log(JSON.stringify({ wrote: path.relative(ROOT, OUT), baseline: report.baseline, final: report.final, change: report.change, exactNewPhotos: direct.length, exactAssociations: exactAssociations.length }, null, 2))
