# 0058 Database counts and sample rows go through Payload, not the database

Date: 2026-12-15

## Choice
The Database screen's row counts and sample rows come from the project's own Payload REST API, with the Content screen's places, login and guard rails (decision 0036). Rigora never connects to a database and stores no database credentials. Prisma models get no live data.

## Options
- A read-only database user per environment in the keychain: covers Prisma too, but means database credentials on the user's computer and a direct connection that skips Payload's access rules.
- Payload's REST API with the existing login (chosen): no new secrets, Payload's access rules apply, and the Content screen already checks the address.
