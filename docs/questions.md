# Questions for the stakeholder

The coordinator adds a question here when the stakeholder isn't available. Each question has the default that the
work uses until the stakeholder answers. An answer becomes a row in the [decision log](DECISIONS.md), and the
question leaves this list.

| ID | Question | Default in use | Asked |
|---|---|---|---|
| Q-001 | The deny rules for destructive commands are in `.claude/settings.local.json`, but the running session didn't load them. Will you open `/permissions` one time or restart the session? | The agents follow the written rules in each brief. | 2026-12-22 |
| Q-002 | A long agent ran out of context without an automatic compaction. Do you want a project agent definition with an earlier compaction point (`autoCompactWindow`)? | No definition. Each agent gets one stage and writes a notes file. | 2026-12-23 |
| Q-003 | The editing view models use these defaults. Do you want to change one? Undo for 8 seconds after a removal. A date such as `3/4/2015` is refused as ambiguous. A new read starts without a date. A valid ISBN in the card catalog brings its book without Enter. The books of a removed custom status become unread. A bulk list takes ISBNs only. | The defaults as listed. | 2026-12-23 |
| Q-004 | The SSH agent refused to sign after you left ("agent refused operation"), so no branch could be pushed, and no pull request or CI run was possible. The work of the night is in local commits. Will you unlock the agent? Do you want the pushes of a night to go through HTTPS with the GitHub CLI login the next time? | Local commits only. A review and a full local build replace the pull request and CI. The coordinator merges into the local `main` and pushes after the unlock. | 2026-12-23 |
| Q-005 | Import and sync with other book services: the design is in [Import and sync](import-sync.md), and its 10 product questions with options are in [Questions for import and sync](import-sync-questions.md). The research found that Goodreads has no API keys and no feeds for new clients, so only its export file works. Which answers do you choose? | No work on import starts, except the batch lookup in the catalog, which is useful without the answers. | 2026-12-23 |
