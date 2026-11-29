// Rotas de notificações: pessoais (/mine, qualquer perfil com e-mail confirmado) e da equipe (por perfil).
const express = require('express');
const controller = require('../controllers/notifications.controller');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middlewares/auth');

const router = express.Router();
router.use(authenticate);

router.get('/mine', requireVerifiedEmail, controller.listMine);
router.get('/mine/unread-count', requireVerifiedEmail, controller.unreadMineCount);
router.post('/mine/read', requireVerifiedEmail, controller.markMineRead);

const staffOnly = requireRole('admin', 'staff', 'teacher');
router.get('/', staffOnly, controller.list);
router.get('/unread-count', staffOnly, controller.unreadCount);
router.post('/seen', staffOnly, controller.markSeen);

module.exports = router;
