// The Cloudflare Durable Object that keeps Spark accounts, in its own SQLite storage.
// Requests to one object run one at a time, so creating an account can't race with another
// sign-up for the same email.
import { DurableObject } from 'cloudflare:workers';
import { AccountBook, OPS } from './accounts.js';

export class Accounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.book = new AccountBook(ctx.storage);
  }

  async run(op, args) {
    if (!OPS.includes(op)) return { error: 'bad_op' };
    return this.book[op](args && typeof args === 'object' ? args : {});
  }
}
