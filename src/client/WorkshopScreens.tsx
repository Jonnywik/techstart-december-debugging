import { useState, type FormEvent } from 'react';
import type { EventState, TeamState } from '../shared/event';
import { DRIVER_START_MINIMUM, isLobbyReaction, LOBBY_AVATARS, LOBBY_REACTIONS, NICKNAME_LIMIT, type LobbyAvatar, type LobbyReaction } from '../shared/lobby';
import detective from './media/winter-detective.webp';
import architect from './media/bug-architect.webp';
import designer from './media/bug-designer.webp';
import tester from './media/bug-tester.webp';
import builder from './media/bug-builder.webp';
import navigatorBug from './media/bug-navigator.webp';
import scribe from './media/bug-scribe.webp';
import researcher from './media/bug-researcher.webp';
import coder from './media/bug-coder.webp';
import captain from './media/bug-captain.webp';
import happy from './media/reaction-happy.webp';
import sad from './media/reaction-sad.webp';
import excited from './media/reaction-excited.webp';
import crying from './media/reaction-crying.webp';
import ready from './media/reaction-ready.webp';
import angry from './media/reaction-angry.webp';
import { PolicyLinks } from './PolicyPage';

const avatars = {
  debugger: { name: 'Debugger', description: 'Follows the clues until the real bug turns up.', image: detective },
  architect: { name: 'Architect', description: 'Maps out how all the pieces fit together.', image: architect },
  designer: { name: 'Designer', description: 'Makes tricky interfaces feel easy to use.', image: designer },
  tester: { name: 'Tester', description: 'Finds the edge case everyone else missed.', image: tester },
  builder: { name: 'Builder', description: 'Turns a rough idea into something that runs.', image: builder },
  navigator: { name: 'Navigator', description: 'Keeps the team pointed the right way.', image: navigatorBug },
  scribe: { name: 'Scribe', description: 'Writes down the clue before anyone forgets it.', image: scribe },
  researcher: { name: 'Researcher', description: 'Tests every hunch until the evidence agrees.', image: researcher },
  coder: { name: 'Coder', description: 'Turns the fix into clean, working code.', image: coder },
  captain: { name: 'Captain', description: 'Rallies the team when the clock gets loud.', image: captain },
} satisfies Record<LobbyAvatar, { name: string; description: string; image: string }>;

export function lobbyAvatarImage(avatar: LobbyAvatar = 'debugger') {
  return avatars[avatar].image;
}

const reactionFaces = { happy, sad, excited, crying, ready, angry } satisfies Record<LobbyReaction, string>;

export function WorkshopBackdrop() {
  return <div className="start-shapes" aria-hidden="true"><i /><i /><i /><i /></div>;
}

export function JoinScreen({ busy, error, loading, onJoin }: {
  busy: boolean;
  error: string;
  loading: boolean;
  onJoin: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return <main className="festive join-page">
    <WorkshopBackdrop />
    <div className="join-layout">
      <section className="intro" aria-labelledby="event-title">
        <img className="detective-sticker" src={detective} width="640" height="640" alt="" />
        <h1 id="event-title"><span>Debug</span> Detectives</h1>
        <p className="lead">Find the bug. Fix the code. Solve the case.</p>
      </section>
      <section className="card join" aria-labelledby="join-title" aria-busy={loading || busy}>
        <h2 id="join-title">Join your team</h2>
        <p>Use the team code from your facilitator and the email you registered with.</p>
        <form onSubmit={onJoin}>
          <label>Team code<input name="code" placeholder="Enter your team code" maxLength={100} autoComplete="off" autoCapitalize="characters" spellCheck={false} required /></label>
          <label>Your name<input name="name" placeholder="Enter your name" maxLength={80} autoComplete="name" required /></label>
          <label>Registration email<input name="email" type="email" placeholder="you@example.com" maxLength={254} autoComplete="email" required /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={loading || busy}>{loading ? 'Checking your session…' : busy ? 'Joining…' : 'Join the case'}<span aria-hidden="true"> →</span></button>
        </form>
        <PolicyLinks />
      </section>
    </div>
  </main>;
}

export function TeamLobby({ state, busy, error, notice, onReady, onStart, onProfile, onReaction }: {
  state: TeamState | EventState;
  busy: boolean;
  error: string;
  notice: string;
  onReady: () => void;
  onStart: () => void;
  onProfile: (profile: { nickname: string; avatar: LobbyAvatar }) => void;
  onReaction: (reaction: LobbyReaction) => void;
}) {
  const [nickname, setNickname] = useState(state.me.nickname ?? '');
  const [avatar, setAvatar] = useState<LobbyAvatar>(state.me.avatar ?? 'debugger');
  const selected = avatars[avatar];
  const changed = nickname.trim() !== (state.me.nickname ?? '') || avatar !== (state.me.avatar ?? 'debugger');
  const readyCount = state.members.filter(member => member.ready).length;
  const driver = state.me.id === state.driverId;
  const canStart = readyCount >= DRIVER_START_MINIMUM && readyCount === state.members.length;
  return <main className="festive lobby-scene">
    <WorkshopBackdrop />
    <div className="page lobby-page">
      <div className="page-heading lobby-heading">
        <h1>Team lobby</h1>
        <div className="lobby-team-line"><p>{state.team.label}</p><span className="pill">Tier {state.team.tier}</span></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      <section className="lobby-readiness" aria-labelledby="readiness-title" data-can-start={canStart}>
        <div className="readiness-copy">
          <h2 id="readiness-title">{canStart ? 'Ready to start' : 'Getting ready'}</h2>
          <p>{canStart
            ? driver ? 'Starting opens the activity for everyone.' : 'Waiting for your driver to start the activity.'
            : `Your driver can start once at least ${DRIVER_START_MINIMUM} members have joined and everyone is ready.`}</p>
        </div>
        <div className="readiness-progress">
          <p className="ready-count" role="status">{readyCount} of {state.members.length} ready</p>
          <div className="ready-meter" aria-hidden="true">
            {state.members.map((member, index) => <span key={member.id} data-ready={index < readyCount} />)}
          </div>
        </div>
        <div className="readiness-actions">
          {canStart && driver && <button type="button" disabled={busy} onClick={onStart}>Start activity</button>}
          <button type="button" className={state.me.ready ? 'secondary' : undefined} disabled={busy} onClick={onReady}>{state.me.ready ? 'Mark not ready' : 'I’m ready'}</button>
        </div>
      </section>
      <div className="lobby-layout">
        <section className="card lobby-profile">
          <h2>Your detective</h2>
          <p>Pick an avatar and the name your team will see.</p>
          <form onSubmit={event => { event.preventDefault(); onProfile({ nickname, avatar }); }}>
            <div className="avatar-feature" data-avatar={avatar}>
              <div className="avatar-portrait"><img src={selected.image} width="128" height="128" alt="" /></div>
              <div><h3>{selected.name}</h3><p>{selected.description}</p></div>
            </div>
            <fieldset className="avatar-picker" disabled={busy}>
              <legend>Avatar</legend>
              <div className="avatar-grid">{LOBBY_AVATARS.map(id => <label key={id}>
                <input type="radio" name="avatar" value={id} checked={avatar === id} onChange={() => setAvatar(id)} />
                <span className="avatar-choice" data-avatar={id}>
                  <img src={avatars[id].image} width="56" height="56" alt="" />
                  <span>{avatars[id].name}</span>
                </span>
              </label>)}</div>
            </fieldset>
            <label className="nickname-field">
              Event nickname
              <input value={nickname} onChange={event => setNickname(event.target.value)} maxLength={NICKNAME_LIMIT}
                placeholder={state.me.nickname ? 'Use your registration name' : state.me.name} aria-describedby="nickname-hint" />
            </label>
            <small id="nickname-hint">Optional. Leave blank to use your registration name.</small>
            <div className="actions profile-actions">
              <button type="submit" disabled={busy || !changed}>Save profile</button>
              <span role="status">{changed ? 'Unsaved changes' : state.me.avatar && 'Profile saved'}</span>
            </div>
          </form>
        </section>
        <section className="card lobby-roster">
          <div className="section-head"><h2>Your team</h2><span className="pill neutral">{state.members.length} joined</span></div>
          <ul className="members">
            {state.members.map(member => {
              const isSelf = member.id === state.me.id;
              const details = [isSelf && 'You', member.id === state.driverId && 'Driver'].filter(Boolean).join(' · ');
              return <li key={member.id} data-self={isSelf}>
                <span className="member-identity">
                  <span className="roster-avatar" data-avatar={member.avatar ?? 'debugger'}>
                    <img src={avatars[member.avatar ?? 'debugger'].image} width="38" height="38" alt="" />
                  </span>
                  <span><strong>{member.name}</strong>{details && <small>{details}</small>}</span>
                </span>
                <span className="roster-status">
                  <span className="reaction-slot" aria-live="polite">
                    {isLobbyReaction(member.reaction) && <img key={member.reaction} className="roster-reaction" src={reactionFaces[member.reaction]} width="30" height="30" alt={`${member.name} reacted: ${LOBBY_REACTIONS[member.reaction]}`} />}
                  </span>
                  <span className={member.ready ? 'pill ready' : 'pill neutral'}>{member.ready ? 'Ready' : 'Not ready'}</span>
                </span>
              </li>;
            })}
          </ul>
          <section className="lobby-reactions" aria-labelledby="lobby-reactions-title">
            <h3 id="lobby-reactions-title">Send a reaction</h3>
            <div className="reaction-buttons">
              {(Object.keys(LOBBY_REACTIONS) as LobbyReaction[]).map(id => <button key={id} type="button" className="secondary" disabled={busy} data-active={state.me.reaction === id} onClick={() => onReaction(id)}>
                <img src={reactionFaces[id]} width="36" height="36" alt="" />
                <span>{LOBBY_REACTIONS[id]}</span>
              </button>)}
            </div>
          </section>
        </section>
      </div>
    </div>
  </main>;
}
