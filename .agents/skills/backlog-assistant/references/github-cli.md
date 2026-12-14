# GitHub CLI Reference

All GitHub operations use `gh` CLI (authenticated via `gh auth login` with `project` scope — no PAT required).

> **Reminder:** Never print these raw `gh` commands in chat when asking for user `approve`. Show a plain-English explanation of the GitHub action instead.

---

## Resolving Context

From the folder containing `.backlog/config.json`:

- **Repository (`OWNER/REPO`)**: read `repository` from `.backlog/config.json` if present; otherwise run:
  ```bash
  gh repo view --json nameWithOwner -q .nameWithOwner
  ```
  (executed with working directory set to the repository root).
- **Organisation**: `organisation` from `.backlog/config.json`.
- **Project number**: `projectNumber` from `.backlog/config.json`.
- **IssueType field name**: `issueTypeField` from `.backlog/config.json`, defaulting to `"IssueType"`.

---

## Read Operations (No `approve` Required)

### Preflight check

```bash
gh --version
gh auth status
```

Confirm `gh auth status` succeeds and includes the `project` token scope.

### Resolve Project ID and `IssueType` field/options

```bash
gh api graphql -f org="<ORG>" -F number=<PROJECT_NUMBER> -f query='
query($org: String!, $number: Int!) {
  organization(login: $org) {
    projectV2(number: $number) {
      id
      title
      field(name: "IssueType") {
        ... on ProjectV2SingleSelectField {
          id
          name
          options {
            id
            name
          }
        }
      }
    }
  }
}'
```

*(If `issueTypeField` is overridden in config, substitute that name.)*

### Fetch a single Ticket (`#N`)

```bash
gh issue view <NUMBER> --repo <OWNER/REPO> --json number,title,body,url,state,id
```

### Fetch an Epic and all its linked sub-issue Stories

```bash
gh api graphql -H "GraphQL-Features: sub_issues" \
  -f owner="<OWNER>" -f name="<REPO>" -F number=<EPIC_NUMBER> -f query='
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      id
      number
      title
      body
      url
      state
      subIssues(first: 50) {
        nodes {
          id
          number
          title
          body
          url
          state
        }
      }
    }
  }
}'
```

---

## Write Operations (Require Explicit `approve` First)

### 1. Create an Issue (Epic or Story)

Write the clean Markdown body (without local-only notes) to a temporary file or pass via `--body-file`, then:

```bash
gh issue create --repo <OWNER/REPO> --title "<TITLE>" --body-file "<BODY_FILE>"
```

Capture the returned issue URL, number (`#N`), and node ID:

```bash
gh issue view <NUMBER> --repo <OWNER/REPO> --json id,number,url
```

### 2. Add Issue to Shared Project and set `IssueType`

Add the issue to the Project and capture the returned `item.id`:

```bash
gh api graphql -f projectId="<PROJECT_ID>" -f contentId="<ISSUE_NODE_ID>" -f query='
mutation($projectId: ID!, $contentId: ID!) {
  addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
    item {
      id
    }
  }
}'
```

Set `IssueType` (`Epic` or `Story` option ID from the lookup above):

```bash
gh api graphql \
  -f projectId="<PROJECT_ID>" \
  -f itemId="<ITEM_ID>" \
  -f fieldId="<ISSUE_TYPE_FIELD_ID>" \
  -f optionId="<OPTION_ID>" -f query='
mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
  updateProjectV2ItemFieldValue(input: {
    projectId: $projectId
    itemId: $itemId
    fieldId: $fieldId
    value: { singleSelectOptionId: $optionId }
  }) {
    projectV2Item {
      id
    }
  }
}'
```

### 3. Link a Story as a native sub-issue of its Epic

```bash
gh api graphql -H "GraphQL-Features: sub_issues" \
  -f epicId="<EPIC_NODE_ID>" -f storyId="<STORY_NODE_ID>" -f query='
mutation($epicId: ID!, $storyId: ID!) {
  addSubIssue(input: { issueId: $epicId, subIssueId: $storyId }) {
    issue { number }
    subIssue { number }
  }
}'
```

### 4. Update an existing Issue (Epic or Story)

```bash
gh issue edit <NUMBER> --repo <OWNER/REPO> --title "<TITLE>" --body-file "<BODY_FILE>"
```

*(Only pass `--title` if the title changed. Never alter `IssueType` on update.)*

### 5. Batch-creating Draft Stories during Breakdown

Create Stories **in dependency order** (independent / prerequisite Stories first) so that any Story referencing `Blocked by #<N>` can use the real GitHub issue number assigned to its prerequisite. For each Story:
1. Create the issue.
2. Add it to the Shared Project and set `IssueType = Story`.
3. Link it as a native sub-issue of the Epic.

If any step fails mid-batch, report which Stories were created (with their `#N` and URLs) and what failed — do not silently retry or duplicate already-created issues.
