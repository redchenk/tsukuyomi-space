const express = require('express');
const statsRepository = require('../repositories/stats-repository');
const officialUsage = require('../repositories/official-usage-repository');
const { ok, fail } = require('../utils/management-response');

const router = express.Router();

router.get('/stats', (req, res) => {
    try {
        const articles = statsRepository.articleCounters();
        const pendingMessages = statsRepository.pendingMessageCount();
        const users = statsRepository.userCount();
        res.setHeader('Cache-Control', 'private, no-store');
        const views = statsRepository.adminViewCounters({ trend: req.query.trend === '1' });

        ok(res, {
            articles: articles.count || 0,
            pendingMessages: pendingMessages || 0,
            todayViews: views.today || 0,
            totalViews: views.total || 0,
            ...(views.daily && {
                daily: views.daily,
                pendingGalleryComments: require('../services/gallery-discussion').stats().pending
            }),
            users: users || 0
        });
    } catch (error) {
        console.error('Admin stats error:', error);
        fail(res, 500, '无法读取统计数据');
    }
});

router.get('/growth-report', (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    try { ok(res,require('../services/growth-report').report({group:req.query.group, days:req.query.days})); }
    catch (error) { console.error('Growth report failed:',error); fail(res,500,'增长报表暂时无法读取'); }
});
router.get('/analytics', (req, res) => {
    try {
        const views = statsRepository.analyticsViewCounters();
        const articles = statsRepository.articleCounters();
        const messages = statsRepository.allMessageCount();
        const users = statsRepository.userCount();
        const totalViews = views.total || 0;

        ok(res, {
            todayViews: views.today || 0,
            weekViews: views.week || 0,
            monthViews: views.month || 0,
            totalViews,
            articleViews: articles.views || 0,
            articles: articles.count || 0,
            messages: messages || 0,
            users: users || 0
        });
    } catch (error) {
        console.error('Admin analytics error:', error);
        fail(res, 500, '无法读取访问统计');
    }
});

router.get('/official-usage', (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
        ok(res, officialUsage.dailyUsage({ days: req.query.days, end: req.query.end }));
    } catch (error) {
        if (error.status === 400) return fail(res, 400, error.message);
        console.error('Official usage analytics error:', error);
        fail(res, 500, '无法读取官方服务调用统计');
    }
});

module.exports = router;
