---
"@manypkg/cli": patch
---

Skip repository rewrites when the root repository has no protocol, so `manypkg fix` no longer turns `git@github.com:org/repo.git` into a `null//` URL.
