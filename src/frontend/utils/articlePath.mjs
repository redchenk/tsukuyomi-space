export const articlePath = article => article?.id ? `/articles/${encodeURIComponent(article.id)}${article.slug ? `/${encodeURIComponent(article.slug)}` : ''}` : '/stage';
