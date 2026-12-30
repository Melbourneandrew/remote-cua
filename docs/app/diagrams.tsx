import {
  Monitor,
  Server,
  PanelsTopLeft,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import "./diagrams.css";

export function SessionMap() {
  return (
    <figure className="diagram">
      <div className="map">
        <div className="endpoints">
          <div>
            <Monitor aria-hidden size={19} />
            <strong>Browser</strong>
            <span>Viewer and microphone</span>
          </div>
          <div>
            <PanelsTopLeft aria-hidden size={19} />
            <strong>Agent sandbox</strong>
            <span>Desktop and screen-relay</span>
          </div>
        </div>
        <div className="channels">
          <span>
            <ArrowDown aria-label="To host" size={15} /> Audio + text
          </span>
          <span>
            <ArrowUp aria-label="From host" size={15} /> Video
          </span>
          <span>
            <ArrowDown aria-label="To host" size={15} /> Video + frames
          </span>
          <span>
            <ArrowUp aria-label="From host" size={15} /> Input
          </span>
        </div>
        <div className="host">
          <strong>
            <Server size={17} aria-hidden /> Your server
          </strong>
          <span>@remote-cua/server</span>
          <div>Holds credentials · checks actions · sends input</div>
        </div>
        <div className="channels">
          <span>
            <ArrowDown aria-label="To transcriber" size={15} /> Audio
          </span>
          <span>
            <ArrowUp aria-label="From transcriber" size={15} /> Transcript
          </span>
          <span>
            <ArrowDown aria-label="To model" size={15} /> Goal + image
          </span>
          <span>
            <ArrowUp aria-label="From model" size={15} /> Action
          </span>
        </div>
        <div className="endpoints">
          <div>
            <strong>Speech recognition</strong>
            <span>Audio to transcript</span>
          </div>
          <div>
            <strong>Vision model</strong>
            <span>Image and goal to action</span>
          </div>
        </div>
      </div>
      <figcaption>
        In the local demo, the browser and the agent sandbox each connect to the
        host. Only the host contacts model providers.
      </figcaption>
    </figure>
  );
}

enum Lane {
  Browser,
  Server,
  Sandbox,
  Providers,
}
const { Browser, Server: Host, Sandbox, Providers } = Lane;
const names = ["Browser", "Server", "Agent sandbox", "Providers"];
const messages: [Lane, Lane, string, boolean?][] = [
  [Sandbox, Host, "H.264 video"],
  [Host, Browser, "Live desktop"],
  [Browser, Host, "Voice audio"],
  [Host, Providers, "Stream audio"],
  [Providers, Host, "Final transcript"],
  [Sandbox, Host, "Screenshot"],
  [Host, Providers, "Goal + image"],
  [Providers, Host, "Click coordinates"],
  [Sandbox, Host, "Fresh image"],
  [Host, Sandbox, "Click", true],
  [Sandbox, Host, "New frame"],
  [Host, Browser, "Updated view"],
];
export function ClickSequence() {
  return (
    <figure className="diagram">
      <div className="sequence">
        <div className="lanes">
          {names.map((name) => (
            <strong key={name}>{name}</strong>
          ))}
        </div>
        <ol>
          {messages.map(([from, to, label, checkScreen]) => (
            <li key={label}>
              {checkScreen && (
                <div className="gate">
                  Continue only if the screen is unchanged and the user hasn’t
                  interrupted.
                </div>
              )}
              <div className="signal">
                <span className="sr">
                  {names[from]} to {names[to]} —{" "}
                </span>
                <div
                  className={from > to ? "leftward" : "rightward"}
                  style={{
                    marginLeft: 12.5 + Math.min(from, to) * 25 + "%",
                    width: Math.abs(from - to) * 25 + "%",
                  }}
                >
                  <span>{label}</span>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <figcaption>
        One click on a visible “Last month” option. Audio and video continue
        streaming while the server waits for coordinates.
      </figcaption>
    </figure>
  );
}
