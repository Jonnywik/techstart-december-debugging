import { useEffect } from 'react';

type Policy = 'privacy' | 'terms';

export function PolicyLinks({ current }: { current?: Policy }) {
  return <nav className="policy-links" aria-label="Workshop policies">
    <a href="/privacy" aria-current={current === 'privacy' ? 'page' : undefined}>Data Privacy Policy</a>
    <a href="/terms" aria-current={current === 'terms' ? 'page' : undefined}>Terms of Service</a>
  </nav>;
}

export function PolicyPage({ policy }: { policy: Policy }) {
  const title = policy === 'privacy' ? 'Data Privacy Policy' : 'Terms of Service';
  useEffect(() => { document.title = `${title} | Debug Detectives`; }, [title]);

  return <main className="page policy-page">
    <a className="policy-back" href="/">Back to workshop</a>
    <article className="card policy-document">
      <h1>{title}</h1>
      {policy === 'privacy' ? <PrivacyPolicy /> : <TermsOfService />}
    </article>
    <PolicyLinks current={policy} />
  </main>;
}

function PrivacyPolicy() {
  return <>
    <p>This policy describes how Debug Detectives handles information for the DOST START workshop.</p>
    <section>
      <h2>What the app collects</h2>
      <p>The join form asks for your name, registration email, and team code. The server uses your code to find your team and stores your name and email with your participant record. The lobby stores your chosen nickname and avatar, plus your latest emoji reaction and when you sent it. As you participate, the app records team membership, readiness, driver assignments, any saved drafts, and any submitted code, findings, or Case Reports. Submission records include timestamps and, where grading is enabled, results.</p>
    </section>
    <section>
      <h2>How the app uses this information</h2>
      <p>The app uses workshop data to manage team seats, restore sessions, share work within a team, and track submissions. In event mode, automated checks evaluate submitted code or structured findings. Correctness, submission timing, and any recorded penalties contribute to team scores. Written Case Reports are ungraded.</p>
      <p>The app uses session cookies for participant and facilitator access. It also uses network addresses and recent attempt times to limit repeated join and sign-in attempts.</p>
    </section>
    <section>
      <h2>Who can see it</h2>
      <p>Teammates see the nickname you choose or your registration name if you leave it blank. They also see your avatar, brief lobby reactions, readiness, and driver status, along with your team’s shared draft. Facilitators can view registered roster names and submission status. In event mode they can export team and submission records for review. The projection view shows team labels and tiers, plus submission status or scores, ranks, and completion counts depending on the mode.</p>
    </section>
    <section>
      <h2>Storage and retention</h2>
      <p>Workshop records are stored in the app’s server database. The app currently has no automatic deletion schedule for these records. Contact DOST START for the retention period that applies to the event. Clearing a session cookie removes browser access to that session while the server record remains.</p>
    </section>
    <section>
      <h2>Your rights and contact</h2>
      <p>You can ask about your personal data or request access, correction, or deletion where applicable. Contact the workshop organizer, DOST START, at <a href="mailto:dost.start@gmail.com">dost.start@gmail.com</a>.</p>
      <p>You can also raise a privacy complaint with the National Privacy Commission. <a href="https://privacy.gov.ph/data-privacy-act/">Philippine Data Privacy Act</a></p>
    </section>
  </>;
}

function TermsOfService() {
  return <>
    <p>These terms apply when you use Debug Detectives for the DOST START workshop.</p>
    <section>
      <h2>Joining and working with your team</h2>
      <p>Use the team code your facilitator gave you and enter your own registration details. Keep your team code within your assigned team. Follow the facilitator’s instructions for readiness, sharing driver control, and working through each round.</p>
    </section>
    <section>
      <h2>Fair use</h2>
      <p>Use the site for the workshop exercises. Respect other participants’ privacy and submit work your team has permission to use. Keep passwords, access keys, and unrelated personal information out of drafts and reports. Do not impersonate others, access another team’s work without permission, or interfere with the site, submissions, or scoring.</p>
    </section>
    <section>
      <h2>Submissions and results</h2>
      <p>Follow the announced round schedule and submission deadline. Use the recorded submission status to check that the app received your work. In event mode, the latest valid online submission for a round before the event locks replaces an earlier online submission. Facilitators handle fallback submissions under the event rules. The demo uses a practice case and records reports as grading pending.</p>
    </section>
    <section>
      <h2>Help and privacy</h2>
      <p>Contact your facilitator during the workshop if you have trouble joining, working on a case, or submitting. For workshop questions, email <a href="mailto:dost.start@gmail.com">dost.start@gmail.com</a>. See the Data Privacy Policy for how the app handles your information.</p>
    </section>
  </>;
}
