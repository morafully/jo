// Calls you back when you are away: an agent that needs you or finished while no Jo window was in
// front gets a Feishu card after a short delay, unless you looked meanwhile. One card per event.
import { execFile } from 'node:child_process';

const WORDS = {
  blocked: { head: '需要你', template: 'orange' },
  error: { head: '出错了', template: 'red' },
  done: { head: '完成了', template: 'green' },
};

export function card(session, openUrl) {
  const w = WORDS[session.state];
  const lines = [`**${session.title}**`, `${session.group} · ${session.id}`];
  if (session.msg) lines.push(session.msg);
  const elements = [{ tag: 'markdown', content: lines.join('\n') }];
  if (openUrl) {
    elements.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '在 Jo 打开' },
      type: 'primary',
      behaviors: [{ type: 'open_url', default_url: openUrl }],
    });
  }
  return {
    schema: '2.0',
    header: { title: { tag: 'plain_text', content: `${session.agentLabel || '终端'} ${w.head}` }, template: w.template },
    body: { elements },
  };
}

export class Notifier {
  constructor({ sessions, config, openUrl = () => null, log = () => {} }) {
    this.sessions = sessions;
    this.config = config;
    this.openUrl = openUrl;
    this.log = log;
    this.sent = new Map(); // id → attentionAt already sent
    sessions.on('attention', (s) => this.consider(s));
  }

  get feishu() {
    return this.config.notify?.feishu || {};
  }

  consider(s) {
    if (!this.feishu.enabled || !this.feishu.to || !WORDS[s.state]) return;
    if (this.sessions.present()) return;
    setTimeout(() => {
      const now = this.sessions.get(s.id);
      // Still waiting on you, nobody looked, and this exact event was not sent before.
      if (!now || !now.unread || now.attentionAt !== s.attentionAt || this.sessions.present()) return;
      if (this.sent.get(s.id) === now.attentionAt) return;
      this.sent.set(s.id, now.attentionAt);
      this.send(now)
        .then((out) => this.log(`notify ${s.id}: sent ${out.match(/om_\w+/)?.[0] || ''}`))
        .catch((e) => this.log(`notify ${s.id}: ${e.message}`));
    }, (this.feishu.delaySeconds ?? 20) * 1000);
  }

  send(s, { dryRun = false } = {}) {
    const content = JSON.stringify(card(s, this.openUrl(s.id)));
    const args = ['msg', 'send', '--receive-id-type', 'email', '--receive-id', this.feishu.to, '--msg-type', 'interactive', '--content', content];
    if (dryRun) args.push('--dry-run');
    return new Promise((resolve, reject) => {
      execFile(this.feishu.cli || 'feishu-cli', args, { timeout: 30000 }, (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message).trim().slice(0, 300)));
        else resolve(stdout);
      });
    });
  }
}
