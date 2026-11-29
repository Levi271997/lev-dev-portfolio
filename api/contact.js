// Vercel serverless function: checks the reCAPTCHA v3 token with Google, then forwards the message to FormSubmit.
// Needs the RECAPTCHA_SECRET environment variable (Vercel > Settings > Environment Variables).

const SITE = 'https://lev-dev-portfolio.vercel.app';
const MIN_SCORE = 0.5; // 0 = almost certainly a bot, 1 = almost certainly a person
const FORMSUBMIT_TARGET = process.env.FORMSUBMIT_TARGET || 'levijanmartz27@gmail.com';
const SERVICES = ['Web development', 'SEO services', 'Video editing', 'Graphic design', 'Web design', 'App development'];

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ success: false, message: 'Bad request.' }); }
  }
  const name = clean(body.name, 120);
  const email = clean(body.email, 200);
  const message = clean(body.message, 5000);
  const services = (Array.isArray(body.services) ? body.services : []).filter((s) => SERVICES.includes(s));

  // Hidden spam-trap field: people never see it, bots fill it in. Pretend it worked.
  if (clean(body._honey, 200)) return res.status(200).json({ success: true });

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !services.length) {
    return res.status(400).json({ success: false, message: 'Please fill in your name, a valid email and at least one service.' });
  }

  const secret = process.env.RECAPTCHA_SECRET;
  if (!secret) {
    console.error('RECAPTCHA_SECRET is not set');
    return res.status(500).json({ success: false, message: 'The form is not set up yet. Please message me on WhatsApp.' });
  }

  // 1. Ask Google whether this looks like a real person
  let check;
  try {
    const verify = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret,
        response: clean(body.token, 4000),
        remoteip: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(),
      }),
    });
    check = await verify.json();
  } catch (err) {
    console.error('reCAPTCHA verify failed', err);
    return res.status(502).json({ success: false, message: 'Could not verify the captcha. Please try again.' });
  }

  if (!check.success || check.action !== 'contact' || typeof check.score !== 'number' || check.score < MIN_SCORE) {
    console.warn('reCAPTCHA rejected', { success: check.success, action: check.action, score: check.score, errors: check['error-codes'] });
    return res.status(403).json({ success: false, message: 'Your message was flagged as spam. Please try again, or message me on WhatsApp.' });
  }

  // 2. Passed: forward to FormSubmit, which emails it on
  const list = services.join(', ');
  try {
    const send = await fetch('https://formsubmit.co/ajax/' + FORMSUBMIT_TARGET, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: SITE, Referer: SITE + '/' },
      body: JSON.stringify({
        name, email, services: list, message: message || '(no message)',
        _subject: 'Customer inquiry - ' + list,
        _replyto: email, _template: 'table', _captcha: 'false',
      }),
    });
    const result = await send.json().catch(() => ({}));
    if (!send.ok || result.success === 'false' || result.success === false) {
      console.error('FormSubmit rejected', send.status, result);
      return res.status(502).json({ success: false, message: result.message || 'Something went wrong. Please try again, or message me on WhatsApp.' });
    }
  } catch (err) {
    console.error('FormSubmit request failed', err);
    return res.status(502).json({ success: false, message: 'Something went wrong. Please try again, or message me on WhatsApp.' });
  }

  return res.status(200).json({ success: true });
};
