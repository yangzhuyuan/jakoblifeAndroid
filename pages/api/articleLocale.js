import { resolveAppLocale } from './appLocale.js'
import { APP_IP_CN, APP_IP_US } from './appBaseHosts.js'

// Follow the active domain configuration; Spanish/Arabic IDs are shared across environments.
const ARTICLE_ORIGINS = [APP_IP_CN, APP_IP_US].map(url => String(url || '').replace(/\/+$/, '').toLowerCase())
const ARTICLE_IDS = {
	1: { es: 1176, ar: 1177 },
	1149: { es: 1176, ar: 1177 },
	1130: { es: 1174, ar: 1175 },
	1150: { es: 1174, ar: 1175 },
	1111: { es: 1180, ar: 1181 },
	1131: { es: 1182, ar: 1183 },
	1134: { es: 1184, ar: 1185 },
	1135: { es: 1186, ar: 1187 },
	1136: { es: 1188, ar: 1189 },
	1137: { es: 1190, ar: 1191 },
	1138: { es: 1192, ar: 1193 },
	1151: { es: 1198, ar: 1199 },
	1155: { es: 1198, ar: 1199 },
	1152: { es: 1194, ar: 1195 },
	1153: { es: 1196, ar: 1197 },
	1154: { es: 1196, ar: 1197 },
	1156: { es: 1172, ar: 1173 },
	1157: { es: 1172, ar: 1173 },
	1158: { es: 1170, ar: 1171 },
	1159: { es: 1170, ar: 1171 },
	1160: { es: 1168, ar: 1169 },
	1161: { es: 1168, ar: 1169 },
	1166: { es: 1178, ar: 1179 },
	1167: { es: 1178, ar: 1179 }
}

// Apply after each page's existing Chinese/English selection; preserve its fallback.
export function getLocalizedArticleId(articleId, apiUrl, locale = uni.getLocale()) {
	const origin = String(apiUrl || '').replace(/\/+$/, '').toLowerCase()
	if (!origin || !ARTICLE_ORIGINS.includes(origin)) return articleId
	const language = resolveAppLocale(locale)
	if (language !== 'ar' && language !== 'es') return articleId
	const article = ARTICLE_IDS[articleId]
	return article && article[language] || articleId
}
