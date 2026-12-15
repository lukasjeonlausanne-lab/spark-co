# Spark & Co

Spark is a personal assistant. Sign in with **Microsoft 365** or **Google**, press the blue spark, and Spark tells you what matters today: priorities, meetings, email and messages, out loud if you like.

**Live:** https://spark.sparkandco.workers.dev (hosted free on Cloudflare Workers)

- **Read-only:** Spark can't send, change or delete anything.
- **No database:** sign-in is kept in an encrypted cookie in your own browser.
- **AI:** works without a key (built-in assistant); optional GitHub Models or Azure OpenAI.
- **Sign-in:** through Nylas, no Azure or Google Cloud setup needed.

Setup, keys and security details: [SETUP.md](SETUP.md).

Checks: tests run before every publish and on every push, and a live check runs every 6 hours and opens a GitHub issue if something breaks. See SETUP.md → *Safety nets* and *If something goes wrong*.
