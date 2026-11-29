// Rotas públicas e autenticadas de autenticação, recuperação de conta e OAuth.
const router = require('express').Router();
const authController = require('../controllers/auth.controller');
const oauthController = require('../controllers/oauth.controller');
const { authenticate } = require('../middlewares/auth');

router.post('/register', authController.register);
router.post('/login', authController.login);
router.get('/me', authenticate, authController.me);
router.get('/me/data', authenticate, authController.myData);
router.delete('/me', authenticate, authController.deleteMe);
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password', authController.resetPassword);
router.post('/verify-email', authController.verifyEmail);
router.post('/resend-verification', authenticate, authController.resendVerification);
router.post('/refresh', authenticate, authController.refresh);

router.get('/oauth/providers', oauthController.providers);
router.get('/oauth/google/start', oauthController.googleStart);
router.get('/oauth/google/callback', oauthController.googleCallback);

module.exports = router;
