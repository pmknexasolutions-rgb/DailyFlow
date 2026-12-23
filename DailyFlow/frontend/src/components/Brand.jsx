export function PMK() {
  return <span className="pmk"><img src="/pmk.jpeg" alt="PMK Nexa Solutions" /></span>;
}

export function AccessLayout({ title, subtitle, children }) {
  return (
    <main className="access">
      <aside className="brand-art" aria-label="DailyFlow">
        <div className="wordmark">DailyFlow<span>.</span></div>
        <h2>One place for<br/>your team’s<br/><em>daily work.</em></h2>
        <div aria-hidden="true" className="sweep">
          {Array.from({length: 36}, (_, i) => (
            <i key={i} style={{"--i": i}}/>
          ))}
        </div>
      </aside>
      <section className="access-panel">
        <div className="access-body">
          <div className="access-logo"><PMK/><strong>DailyFlow</strong></div>
          <h1>{title}</h1>
          <p className="mb-7 mt-2 text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </section>
    </main>
  );
}
