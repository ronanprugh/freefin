# Set up your own FreeFin

Your copy runs in your own Vercel account, with your own database, password and bank keys.
The person who sent you this can't see any of it, and neither can anyone else who runs
FreeFin.

There are two ways to do it. Both end with the same app.

- **[With Claude](#with-claude):** paste a prompt. It stops only when it needs you.
- **[By hand](#by-hand):** run about ten commands.

## What you need

- A Mac or Linux computer, or Windows with WSL. The password command doesn't work in
  PowerShell.
- A free [Vercel](https://vercel.com/signup) account. The free plan is for personal,
  non-commercial use.
- [Node.js](https://nodejs.org) 22 or newer.
- For automatic bank sync, your own [Plaid](https://dashboard.plaid.com/trial-plan)
  account. Without one, you can upload CSV files from your bank instead.

You don't need a GitHub account.

## With Claude

This needs [Claude Code](https://code.claude.com/docs) in a terminal or in the Claude
desktop app, because Claude has to run commands on your computer. Open it in the folder
where you want FreeFin to live, then paste all of this:

```text
Set up my own copy of FreeFin, a private budgeting app, from
https://github.com/ronanprugh/freefin. It should run in my own Vercel account with my own
Neon database.

How to work:
- Do every step you can yourself, in order, without asking me to confirm each one. Stop
  only for a step marked MY TURN, a choice only I can make, or a problem you can't fix.
- When you stop, give me one short instruction that says exactly what to open, click or
  run. Continue when I say it's done.
- Never ask me to paste a password, key or token into this chat, and never print one. I
  enter those myself.
- Use only free plans. Stop and ask before anything that could cost money.
- Don't delete or change any Vercel project or database that already exists.
- Explain things in plain words. I may not be a programmer.

Steps:
1. Check that this is macOS, Linux or WSL, and that Node.js is 22 or newer. If pnpm or the
   Vercel CLI is missing, install it: npm install -g pnpm vercel@latest
2. Run: vercel whoami. If I'm signed out, start: vercel login. MY TURN: I approve the
   sign-in in my browser, creating a free account first if I need one.
3. If I belong to more than one Vercel team, ask me which one to use. Check with
   "vercel project ls" that no project is already called freefin. If one is, use another
   folder name in step 4, because the project is named after the folder.
4. Download the code without its Git history. Don't use git clone: Vercel can refuse to
   deploy commits written by someone else.
     mkdir freefin
     curl -fsSL https://github.com/ronanprugh/freefin/archive/refs/heads/main.tar.gz | tar xz --strip-components=1 -C freefin
     cd freefin
     pnpm install --frozen-lockfile
   Read README.md and docs/setup.md there. If they differ from this prompt, tell me.
5. Create the project: vercel link --yes (add --scope if I chose a team). Don't connect a
   Git repository.
6. MY TURN: ask me to open my Vercel team's settings, find the option about using my
   content to train AI models, and turn it off. It is on by default on the free plan.
7. Create the database, on the free plan and for production only:
     vercel integration add neon --name freefin-db --billing-plan free_v3 --meta region=iad1 --meta auth=false -e production --no-env-pull
   If the plan name was changed, "vercel integration add neon --help" lists the current
   ones. MY TURN, if asked: I accept the terms in my browser. Never accept them for me.
   Check with "vercel env ls production" that DATABASE_URL is there.
8. Find my time zone from this computer, in the form America/New_York, and save it:
     printf %s "THE_TIME_ZONE" | vercel env add APP_TIMEZONE production
9. Create the tables: vercel env run -e production -- pnpm db:migrate
10. Turn on bank sync and publish: pnpm sync:setup
11. MY TURN: give me one command to run in my own terminal, with the full folder path
    filled in. It asks for a new password twice, then publishes again:
      cd "THE_FULL_PATH" && pnpm password:set
    Remind me to save the password in a password manager. Don't run this one yourself.
12. Find the app's public address, the short one ending in vercel.app. Check that opening
    it leads to a sign-in page. If it doesn't, read the deployment's logs and fix it.
13. MY TURN: give me the address. I sign in with any username and my new password, then
    choose my username.
14. MY TURN, only if I want automatic bank sync: I create a free Plaid account at
    https://dashboard.plaid.com/trial-plan. In FreeFin I open Settings, add my client ID
    and production secret, and link a bank. If I'd rather not, tell me how to upload a CSV.

At the end, tell me the app's address, where the folder is, what you couldn't check, and
that docs/setup.md explains how to update.
```

## By hand

Run these one at a time in a terminal.

**1. Install the tools and sign in to Vercel.**

```bash
npm install -g pnpm vercel@latest
vercel login
```

**2. Download FreeFin.** Don't use `git clone`: Vercel can refuse to deploy commits written
by someone else.

```bash
mkdir freefin
curl -fsSL https://github.com/ronanprugh/freefin/archive/refs/heads/main.tar.gz | tar xz --strip-components=1 -C freefin
cd freefin
pnpm install --frozen-lockfile
```

**3. Create your Vercel project.** It is named after the folder. If you already have a
project called `freefin`, rename the folder first, or this will link to that one.

```bash
vercel link --yes
```

**4. Opt out of AI training.** On the free plan, [Vercel's terms](https://vercel.com/legal/terms)
let it use your content to train AI models unless you turn that off. Look for the option in
your team's settings on vercel.com.

**5. Create your database.** You may be asked to accept Neon's terms in your browser.

```bash
vercel integration add neon --name freefin-db --billing-plan free_v3 --meta region=iad1 --meta auth=false -e production --no-env-pull
```

**6. Set your time zone.** Change `America/New_York` to
[yours](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones).

```bash
printf %s "America/New_York" | vercel env add APP_TIMEZONE production
```

**7. Create the tables.**

```bash
vercel env run -e production -- pnpm db:migrate
```

**8. Turn on bank sync and publish.** This makes the key that encrypts your bank access. Do
it even if you only plan to upload files, because it also publishes the app.

```bash
pnpm sync:setup
```

**9. Choose your password.** Nobody can sign in until this is done. Save it in a password
manager.

```bash
pnpm password:set
```

**10. Sign in.** Open the address ending in `vercel.app` from the last command. Type any
username with your new password, and FreeFin then asks you to choose your username.

## Link your banks

1. Create a [Plaid](https://dashboard.plaid.com/trial-plan) account. The free Trial plan is
   for new accounts in the US and Canada, and allows 10 bank connections in total. Removing
   one doesn't give it back, so avoid linking the same bank twice.
2. In FreeFin, open **Settings**, then add your Plaid client ID and **production** secret.
3. Link a bank. New transactions then arrive every morning.

Some banks ask how long to allow access. When that runs out, you'll need to link again.

To skip Plaid, download a CSV from your bank and add it under **Settings, Upload**.

## Connect Claude to your budget

Optional. Create a key under **Settings, API access**, then follow
[Connecting](reference/mcp.md#connecting) with your own address. A read-only key is the
safer choice.

## Who can see what

| Who                        | What they can see                                               |
| -------------------------- | --------------------------------------------------------------- |
| Whoever sent you this      | Nothing. Your copy never contacts theirs                        |
| Vercel and Neon            | They store and run your copy, so you rely on them to protect it |
| Plaid                      | The accounts you link, if you use it                            |
| Yahoo Finance              | The symbols of investments you hold, to look up past prices     |
| Someone you invite         | Only their own data                                             |
| You, if you invite someone | Their data too, because you own the database                    |

The last row is why it's better for each person to have their own copy.

Turn on two-factor sign-in for Vercel. Anyone who gets into that account can reach your
budget.

## Update

Your copy changes only when you update it. The code is public, so you can
[see what changed](https://github.com/ronanprugh/freefin/commits/main) first.

Run this in the folder that contains `freefin`. It downloads the new version beside the old
one, reuses your project and database, and publishes.

```bash
mkdir freefin-new
curl -fsSL https://github.com/ronanprugh/freefin/archive/refs/heads/main.tar.gz | tar xz --strip-components=1 -C freefin-new
cp -R freefin/.vercel freefin-new/
cd freefin-new
pnpm install --frozen-lockfile
vercel env run -e production -- pnpm db:migrate
vercel deploy --prod
```

When the new version works, delete the old `freefin` folder and rename `freefin-new` to
`freefin`. Your data is in the database, not in either folder.

## If something goes wrong

- **You forgot your username or password.** Run `pnpm password:set` in the folder again.
- **"Git author must have access".** The folder has Git history in it. Download it again as
  in step 2 and copy your `.vercel` folder across.
- **The sign-in page says something went wrong.** The tables may be missing. Run step 7
  again.
- **Linked banks stopped working after you changed `ENCRYPTION_KEY`.** Bank access can't be
  read without the original key. Link the banks again.
