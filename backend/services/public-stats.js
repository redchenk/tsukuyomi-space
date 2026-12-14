const config = require('../config');
const stats = require('../repositories/stats-repository');

// Use the same live counters on initial load, after a visit, and in the full
// Hub response. Never cache these values across an account or day boundary.
function publicStats() {
    const articles = stats.articleCounters();
    const views = stats.publicViewCounters();
    const launchedAt = Number.isFinite(config.siteLaunchedAtMs) ? config.siteLaunchedAtMs : Date.now();
    return {
        articles: articles.count || 0,
        articleViews: articles.views || 0,
        users: stats.userCount(),
        messages: stats.messageCount(),
        todayViews: views.today || 0,
        weekViews: views.week || 0,
        totalViews: views.total || 0,
        uptime: Math.max(0, Math.floor((Date.now() - launchedAt) / 1000))
    };
}

module.exports = { publicStats };
