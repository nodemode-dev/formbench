# Security policy

## Supported versions

Security fixes go into the newest release. Please update before reporting, and
check whether the problem is still there.

| Version | Supported |
| --- | --- |
| 0.17.x (latest release) | Yes |
| Anything older | No |

## Reporting a vulnerability

**Do not open a public issue for a security problem.** Use GitHub's private
reporting instead: on the repository's **Security** tab, choose **Report a
vulnerability**. Include what you found, the steps to reproduce it, the version and
platform, and what an attacker could do with it.

You can expect an acknowledgement within a week. We will keep you informed while it
is fixed and credit you in the release notes, unless you would rather not be named.

## What counts

FormBench runs on your own machine, and its engine listens on 127.0.0.1 only. It reaches
formai.tools for new grades and app versions, to send a benchmark when you submit one, and
to link your GitHub account when you ask for it. The things that matter most are the ways
something outside it could get in, or something could leave without you:

- **The engine**: another computer, or a web page you visit, making it run a command or
  read your sessions.
- **Agents**: an agent connected through FormBench's MCP server making a change you did
  not allow, or sending or reviewing a benchmark at all.
- **What you send**: notes, pictures, file paths or anything else leaving the computer
  that the submit page did not show you first.
- **Reviews**: marking a benchmark as Verified without a key formai.tools has on record,
  or changing a benchmark after it was reviewed.
- **A linked GitHub account**: a benchmark marked as coming from an account its sender did
  not sign in to, or more than the GitHub name and account number being read or kept.
- **The Stage**: getting FormBench to start a program that is not the Form app you
  picked.
- **Grades**: making FormBench accept a data release that does not match its published
  checksum.

A program that already runs as you can read your files with or without FormBench. Bugs
that need that, or a modified build of FormBench, are ordinary bugs: please open an issue
for those.
