# Volatile encrypted Appeal Hold Vault for disputed photos only

`MOMPRD.pdf` specifies deleting every camera frame from RAM immediately after scoring, while `MOM-Judge-Brief.pdf` highlights that immediate deletion leaves nothing for Gemini Helium to inspect during a user appeal. We chose the Judge Brief's approach: passing frames wipe immediately from RAM, while failed/disputed frames stay briefly inside a volatile, encrypted in-memory **Appeal Hold Vault** until the single **Appeal Review** resolves or expires.

## Consequences

- Camera frames are never written to disk or a database.
- Each disputed check-in holds at most one encrypted frame in RAM and wipes it immediately on overturn, confirmation, or TTL expiry.
- Because the vault lives in process memory, single-process deployment (or sticky in-memory store for the hackathon demo) is required for appeals to find their held frame.
