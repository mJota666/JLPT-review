# JLPT classroom database

Use **one DynamoDB Standard table per environment**, with separate items for public prompts, private keys, student work, grade summaries and teacher feedback. Use the same table for five or 100 students. Each common screen has a direct lookup or a bounded query. No secondary index or table scan is needed for the pilot.

The public self-study site saves practice locally. The [pilot classroom](https://mjota666.github.io/JLPT-review/classroom.html) uses Cognito sign-in, an API Gateway JWT authorizer and Lambda. Only authorized backend roles and AWS administrators access DynamoDB.

## Pilot operation

The `jlpt-pilot` stack in `ap-southeast-1` uses the table from `classroom.json`. Generate the full stack with `python aws/pilot.py`. Its inline Python Lambda comes from `aws/api.py`. Use the full generated stack for updates. Deploying the table-only file over this stack would remove the application resources.

The public OAuth configuration in `src/classroom/classroom.controller.ts` comes from the stack outputs. Angular builds the classroom bundle into `dist/angular`. Cognito uses the authorization code flow with PKCE. Passwords stay on Cognito's hosted page. The access token stays in memory for up to one hour. Student drafts use tab storage under the user's ID. Teachers should save drafts before leaving or signing out. API routes are `GET /class`, `POST /submit`, and teacher-only `GET` and `POST /review/{studentSub}`. A release atomically writes the final marks with a revision condition and updates the pending state.

`GET /class?assignment=all` lists assignments and progress. Each detail, submission and review route accepts `?assignment=03` (defaults to `01` for Bài 1 & 2). Each question is worth one point. Exercises 03–07 release all ten grades immediately. Only assignments with writing require teacher review.

To publish additional ten-question quizzes, pass a private JSON file path to `aws.enroll.publish_choices(path)` as a Python `Path`. Each array entry needs a unique zero-padded `number`, a `title` and ten `questions` with `type: "choice"`, `prompt`, four `choices`, matching `answer` and `why`. The transaction creates the assignments, prompts and answer keys together and rejects overwrites. Keep this file outside the repository.

`aws/enroll.py` targets the pilot stack and imports the public N3 bank once. For first setup, create a private Windows directory at `%LOCALAPPDATA%\JLPT-Pilot` with inheritance disabled and access restricted to the current user before running it. Credential files contain username, initial password and sign-in URL. Keep them out of Git. Share each file privately with its intended user only. Temporary passwords expire after seven days and must be changed at first login. Recovery is administrator-only. Re-running enrollment does not reset existing logins.

For a new class, set `JLPT_INITIAL_TEACHER` to the initial teacher username before setup. Without it, setup creates no accounts. Teachers use **Thêm học viên** on the class dashboard to call `POST /students` with a username and temporary password. Cognito suppresses invitations and requires a password change at first login. Copy details before closing, then send them privately. Passwords are never written to DynamoDB. Duplicate names cannot reset accounts. If membership creation fails after Cognito succeeds, an administrator must verify the account and reconcile its membership before sharing it.

**Học viên** removes or restores student access with `POST /students` and a student ID and active flag. A removed member retains submissions but has no classroom access. Only teachers can list, remove, or restore students.

Teachers can edit assignments 03–07 with `GET` and `POST /assignment?assignment=03`. A revision check prevents conflicting edits. Changing a question creates a new quiz version for future submissions. Existing submissions keep their original prompts and grading rules. Title or lock changes preserve drafts. Locked assignments remain visible and return HTTP 423 on student reads and submissions.

## Teacher submission email

The pilot uses a separate standard SNS topic named `<stack-name>-submissions` in the same account and region. Create it before deployment, subscribe only the authorized teacher using the email protocol, and have the teacher confirm the subscription. Keep the address out of Git. Remove the subscription when changing teachers. SNS email works only while the subscription is confirmed.

For branded email, pass `MailFrom` and `MailTo` to CloudFormation. Use a verified SES sender and a comma-separated list of authorized recipients without spaces. The SES sandbox requires verification of all addresses in the stack region. Keep recipients in sync with the SNS fallback, including when a teacher leaves. SES sends to BCC. If either parameter is empty, or SES rejects or throttles the message, the worker uses the plain SNS notification. The subscription link in SNS messages controls SNS only.

To prefer Gmail, enable Gmail API in a dedicated Google Cloud project. Configure an external OAuth app with Gmail send and email identity scopes. Use production publishing status for long-lived access. Testing grants can expire after seven days. Create a Desktop OAuth client and keep its JSON outside this repository. With the pilot deployed and a local AWS session with Lambda configuration read and SSM write access, run the following from the repository root with `boto3[crt]` installed.

```powershell
python -B aws/connect_gmail.py "C:\private\client_secret.json"
```

Sign in as the configured sender. The local loopback callback checks the account before saving a SecureString at `/jlpt-pilot/gmail`. Gmail gets send access without mailbox read access. The worker uses BCC. Missing credentials, failed token refresh and explicit Gmail rejections (400, 401, 403, 429) fall back to SES. Ambiguous send failures use the existing stream retry. To disconnect, revoke the app in Google and remove the parameter. Never commit OAuth files or tokens.

Each submission transaction writes one temporary `MAIL#n3` item. Replaying the request or returning grades creates no extra item. The filtered stream invokes `aws/notify.py`. The email includes the student login name, lesson, submission time in Vietnam, grading status and a classroom link. It excludes grades and answers. The stack embeds `email-header.jpg` in the worker for inline display.

The worker deletes the item after Gmail, SES or SNS accepts the message. A failure between sending and deletion can cause a duplicate. Check notification Lambda logs and remaining mail items after prolonged outages. Acceptance does not prove inbox delivery. Run `python tests/notifications.py` for an offline check.

## What people see

| Moment | Student | Teacher |
| --- | --- | --- |
| Open assignment | Current instructions and questions, no key | Roster with submitted and missing students |
| Submit once | Per-question results and explanations for three automatic types. Example **26/30**, 10 writing answers pending | One new pending submission |
| Save a review | Same provisional result, no draft feedback | Ten writing marks and private draft comments, resumable |
| Release one review | Example **34/40** with writing breakdown and individual comments | One fewer pending submission |

The numbers come from this N3 assignment. Calculate all denominators from the published grading rules. A pending mark is absent, never zero. An all-automatic assignment can go directly to released.

## Keys and ownership

Use string partition key `PK` and sort key `SK`. Substitute opaque server identifiers for text in braces. Accept only bounded IDs without `#`. Use Cognito `sub` from the validated token for `{u}`, with one user pool per environment. Store no passwords or access tokens here.

| Item | PK | SK | Values |
| --- | --- | --- | --- |
| Class | `CLASS#{c}` | `META` | display name, createdAt |
| Membership | `CLASS#{c}` | `MEMBER#{u}` | classRole (teacher or student), displayName |
| My classes | `USER#{u}` | `CLASS#{c}` | Directory link only |
| Published quiz | `QUIZ#{q}` | `V#{v}#PROMPTS` | owner, title, ordered question definitions |
| Private grading key | `QUIZ#{q}` | `V#{v}#KEY` | rules by question ID, grader version, explanations, rubrics |
| Class assignment | `CLASS#{c}` | `ASSIGN#{a}` | quizVersion, title, phase OPEN or CLOSED, optional dueAt |
| Work | `CLASS#{c}#ASSIGN#{a}` | `WORK#{u}` | requestId, quizVersion, answers by question ID, autoScores, submittedAt |
| Grade summary | same assignment partition | `STATE#{u}` | phase PENDING or RELEASED, autoEarned, autoMax, manualMax, submittedAt. On release add manualEarned, totalEarned, releasedAt, releasedBy |
| Private review | same assignment partition | `REVIEW#{u}` | marks by question ID, reviewer, updatedAt, revision |

Keep assignment IDs unique within a class. Use UTC server timestamps. Treat a quiz reference such as `n3-v1` as an immutable pair of quiz ID and version. Never use the current question text or array position as an ID. Assign IDs once during import.

* Create and remove both membership links in one transaction. Only an authorized teacher or administrator can enroll people. The class membership item is the authority. A directory link does not grant access.
* Publish both quiz items together with create-only conditions. Validate the complete definition before publishing. A class assignment can only reference an authorized published version. Lock that reference when opening. Editing creates a new version. Existing work still renders against the original key.
* Use one final submission per student per assignment. Drafts may stay local, scoped to user and assignment and cleared on sign-out. A retake uses a new assignment referencing the same quiz. No old work is overwritten.

## Four question contracts

Each definition has `id`, `type`, `schemaVersion`, `maxPoints`, `grading` (auto or teacher), and `content`. Store the submitted value at `answers[id]`. Use native DynamoDB maps, lists, strings and numbers. Version the content shape separately from the published quiz revision.

| Type v1 | Content shown before submission | Submitted value | Private key and server rule |
| --- | --- | --- | --- |
| `choice` | Prompt and options with stable IDs | `"opt1"` | Exactly one valid option ID. Compare with correct ID |
| `fill` | Prompt and optional hint | `"どおり"` | Normalize Unicode NFKC, whitespace and specified punctuation on both sides. Compare with accepted variants |
| `order` | Phrase chips with stable IDs | `["p1","p4","p2","p3","p0"]` | Require every ID exactly once. Match an allowed sequence, including valid alternative orders |
| `write` | Situation and grammar pattern | `"雨が降らないうちに、駅まで歩きましょう。"` | Teacher awards points using rubric and adds individual feedback. No automatic penalty for different wording |

Example fragments for one student, with fields shortened for readability.

```json
{
  "answers": {"q001":"opt1","q011":"どおり","q021":["p1","p4","p2","p3","p0"],"q031":"雨が降らないうちに、駅まで歩きましょう。"},
  "autoScores": {"q001":1,"q011":1,"q021":1}
}
```

```json
{
  "revision": 2,
  "marks": {"q031":{"points":1,"feedback":"Đúng mẫu うちに. Lời rủ tự nhiên."}}
}
```

To add a type, implement its versioned renderer, input validator, and automatic grader or manual rubric. Register the supported type/version pair in the publisher and backend. Reject unsupported pairs at publish and submit. Keep old handlers available for old assignments. For example, a later multiple-select type can store a list of unique option IDs and compare sets. It needs no table migration. Never execute teacher-provided scripts. The existing public N3 data is useful for practice and testing. A private exam requires fresh unpublished material.

## Read and write paths

1. **Dashboard.** Query `USER#{u}` for classes. Verify membership with a strongly consistent read before accessing each class. Query its `ASSIGN#` items. BatchGet that student's known grade-summary keys, retrying unprocessed keys. Teachers query the class roster and a single assignment's `STATE#` prefix and merge by student ID. Missing state means no submission. Filter these small summaries for pending reviews. Open full work only when requested.
2. **Take a quiz.** Check active student membership, open status and due date. Read the pinned prompts by exact key. Return only allowed prompt fields. The browser never receives an entire quiz partition. The server reads the matching private key separately.
3. **Submit.** Accept a request ID and answers only. Validate all required IDs exactly once, types, lengths, and permitted values. Reject unexpected fields. Limit current fill text to 60 characters and writing to 300. Compute automatic grades on the server. Transact a student membership check, assignment open/version/deadline check, and two create-only puts for WORK and STATE. Use `attribute_not_exists(PK)` on both. Return the committed result with explanations only for automatic questions. On retry, authorize again and read existing work consistently. Return the same receipt for the same request ID and identical answers. Otherwise return conflict. Never replace submitted work.
4. **Review.** Check teacher membership for that class. Read work, pinned rubric and any existing review. Save all edited marks as one review. Transact the role check and a pending-state check with a conditional review put. Require absence on first save and matching revision on later edits. Increment revision server-side. Reject unknown question IDs, invalid points or oversized comments. Show a conflict if another teacher saved first.
5. **Release.** Strongly read the exact review revision, validate every manual question has a mark in range, and compute the sum. Transact a teacher check, matching review revision check and a conditional STATE update from PENDING to RELEASED. Store total, teacher ID and time together. A concurrent draft save or second release cannot silently replace grades. The released review is immutable in this pilot.
6. **View results.** A student endpoint derives the student ID only from the verified identity. Read that student's state and work consistently. Return automatic results immediately. Include only the student's own feedback and writing marks after release. Never expose internal reviewer metadata, drafts, or classmates' data. Check roles on every route, disable shared caching of private responses and avoid logging answer bodies.

Keep the table private. No AWS credentials, private answer files or student records belong in `dist/` or Git. Use separate least-privilege backend roles, encryption in transit and DynamoDB encryption at rest. Before real student enrollment, agree on retention and deletion with the school, enable recoverable backups and test restoring access. Table retention and deletion protection alone do not recover an overwritten item.

## Capacity and cost

| Class | Submissions for 15 assignments | Answers at 40 per submission | Writing answers for teacher review |
| --- | ---: | ---: | ---: |
| 5 | 75 | 3,000 | 750 |
| 100 | 1,500 | 60,000 | 15,000 |

One assignment with 100 students has up to 100 grade summaries, 100 work records and 100 reviews. A teacher saves a batch of comments per student. No shared class counter is updated on submission. Teacher time for reviewing 1,000 written answers per full assignment is the main operational constraint.

* **Five-student pilot.** The [CloudFormation template](classroom.json) defaults to 25 provisioned read and 25 write capacity units. Check unused [Standard free-tier allowances](https://aws.amazon.com/dynamodb/pricing/provisioned/) in the account and Region before deployment. Backup, API, authentication, log and other usage can cost extra. Retained tables keep consuming capacity after stack removal.
* **Before a timed class.** Load-test a simultaneous submission burst in staging. A transactional write costs two units per started KiB per item. For a 3 KiB work item and 1 KiB summary, 100 immediate submissions need 800 write units, excluding retries and review writes. Provisioned 25 WCU cannot sustain that rate in one second. Switch the template parameter to `PAY_PER_REQUEST` for unpredictable bursts or provision measured capacity in advance. Both may cost money. Watch throttling, latency and errors. Retry transient failures with bounded exponential backoff and jitter, keeping the original request ID.
* **Boundaries.** Check encoded item sizes including attribute names. Use a conservative 300 KiB application ceiling below DynamoDB's 400 KiB limit. Split longer future quizzes into versioned sections. Store future audio in private S3 with object references. Follow LastEvaluatedKey on every Query, even for small classes. BatchGet supports at most 100 items per request. Add an index only if measured access patterns need one, such as a school-wide pending queue.

If arbitrary cross-class reports and joins become the primary workload, revisit a relational service such as Aurora PostgreSQL. Adding a question type alone does not require changing databases.

## Reproduce the local check

Start [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) on port 8000 using Java 17+ and `java "-Djava.library.path=./DynamoDBLocal_lib" -jar DynamoDBLocal.jar -inMemory -sharedDb -disableTelemetry` from the extracted directory. From the repository root run `python tests/classroom.py` with Node and Python botocore available. The check uses fake credentials, creates a uniquely named local table and removes it afterward.

The test uses all 40 existing prompts with fixture scores, forces pagination, checks transactional guards and simulates feedback visibility. It does not test a deployed API, live billing, IAM, Cognito or production capacity. The template creates database infrastructure only.

[AWS transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) · [Capacity calculations](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/read-write-operations.html) · [Limits](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) · [Pagination](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Pagination.html)
