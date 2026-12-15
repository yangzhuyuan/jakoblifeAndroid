import json
import pathlib

root = pathlib.Path(__file__).resolve().parent
project = root.parent
report = json.loads((root / 'unified-verification.json').read_text(encoding='utf-8'))
assert not report['errors'], report['errors']
assert len(report['records']) == 32
assert len(report['originalArticles']) == 48
assert all(row['unchanged'] for row in report['originalArticles'])

records = [{k: v for k, v in row.items() if k != 'checks'} for row in report['records']]
audit = {
    'cmsOrigins': {'production': 'https://jakoblife.jakob-techs.com', 'qa': 'https://jakoblife-qa.jakob-techs.com'},
    'verifiedDate': report['verifiedDate'],
    'sourceLanguage': 'zh',
    'sourceEnvironment': 'production',
    'sameArticleIdsInBothEnvironments': True,
    'newRecords': records,
    'originalArticlesVerifiedUnchanged': report['originalArticles'],
    'validation': {
        'newRecordsPerEnvironment': 32,
        'nonemptyTranslatedBodiesPerEnvironment': 16,
        'reservedBodiesPerEnvironment': 16,
        'originalChineseEnglishRecordsUnchanged': 48,
        'titlesDescriptionsTextImagesAndLinksMatchDraft': True,
        'normalizedHTMLIdenticalBetweenEnvironments': 32,
        'rawHTMLIdenticalBetweenEnvironments': 26,
        'normalization': report['normalization'],
        'localizationTestsPassed': 29,
        'androidFirstLaunchPolicyLinksVerified': True,
        'deviceRuntimeVerified': False
    },
    'notes': [
        'Both CMS environments use the same Spanish/Arabic IDs 1168–1199 and translations based on existing production Chinese articles. Original Chinese and English records were not edited.',
        'Only CMS browser forms were used for writes. Public article GET requests were used for read-back verification; no direct database access was used.',
        'IDs 1180–1193 and 1196–1197 remain empty because the Chinese source body is empty or only legacy test content. No policy or device instructions were invented.',
        'Watch FAQ illustrations retain all three original image URLs. Binding help and the usage guide retain the video URL from Chinese article 1151.',
        'Privacy policy IDs are es 1174 / ar 1175; service agreement IDs are es 1176 / ar 1177 in both environments. Production 1168–1171 now match the QA body-composition-scale and upper-arm-monitor FAQs.',
        'APP article selection and all four Spanish/Arabic Android first-launch HTML readers use the aligned IDs. Chinese/English article selection and readers are unchanged.',
        'Six HTML bodies differ only in empty editor paragraphs/headings, whitespace, or class ordering. Text, nonempty structure, attributes, images and links match after the documented normalization.',
        'Existing installed packages with embedded old policy IDs require an updated app package; this task did not build or install an APK or verify on a physical device.'
    ]
}
(project / 'docs/cms-article-locales.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
assets_path = project / 'docs/localization-assets.json'
assets = json.loads(assets_path.read_text(encoding='utf-8'))
assets['contentFallback'] = ('Production and QA share Spanish/Arabic CMS IDs 1168–1199 through pages/api/articleLocale.js. '
    'Each environment has 16 nonempty translations based on existing production Chinese sources and 16 reserved empty records where the Chinese source is empty or test-only. '
    'Privacy uses 1174/1175 and service agreements use 1176/1177, including Android first-launch policy links. '
    'All 48 original Chinese/English records are unchanged. See docs/cms-article-locales.json for the verified shared mapping and hashes.')
assets_path.write_text(json.dumps(assets, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
progress = {
    'productionSaved': list(range(1168, 1200)),
    'qaSaved': list(range(1168, 1200)),
    'appMappingUpdated': True,
    'appLocaleTestsPassed': 29,
    'protectedOriginalRecordsVerifiedUnchanged': 48,
    'bothEnvironmentsContentVerified': 32,
    'rawBodyHashIdentical': 26,
    'normalizedBodyHashIdentical': 32,
    'remainingCmsRecords': [],
    'verifiedDate': report['verifiedDate']
}
(root / 'progress.json').write_text(json.dumps(progress, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('Updated CMS audit, asset inventory note, and completion record.')
