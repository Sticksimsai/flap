import { useApi } from "./lib";
/** What is done and what is left before launches open. Public facts only. */
export function Setup() {
  const { data, error } = useApi<any>("/setup", 20_000);
  return (
    <section className="prose wideprose">
      <h1>{data?.live ? "Everything is ready" : "Going live"}</h1>
      <p>{data?.live ? "Launch one small coin yourself with every route on, and check a receipt appears for each, before telling anyone else." : "Launches open when every line below is green. This page updates by itself."}</p>
      {error && <p className="err">{error}</p>}
      {data?.keeper && <p>Keeper wallet: <span className="mono break">{data.keeper}</span></p>}
      {data && <ul className="checks">{data.checks.map((c: any) => <li key={c.name} className={`frame ${c.ok ? "ok" : ""}`}><i role="img" aria-label={c.ok ? "Done" : "To do"} /><b>{c.name}</b><span>{c.note}</span></li>)}</ul>}
    </section>
  );
}
