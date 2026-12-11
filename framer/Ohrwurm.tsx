// Ohrwurm – Song-Ratespiel als Framer Code Component
// Musik kommt über das offizielle SoundCloud-Widget (kein API-Schlüssel nötig).
import { useEffect, useRef, useState } from "react"
import { addPropertyControls, ControlType } from "framer"

const STAGES = [1, 2, 4, 8, 16] // Sekunden pro Stufe
const POINTS = [5, 4, 3, 2, 1] // Punkte je Stufe

declare global {
    interface Window {
        SC: any
    }
}

// Lädt das Widget-Script von SoundCloud genau einmal
function loadScApi(): Promise<void> {
    if (window.SC?.Widget) return Promise.resolve()
    return new Promise((resolve, reject) => {
        const s = document.createElement("script")
        s.src = "https://w.soundcloud.com/player/api.js"
        s.onload = () => resolve()
        s.onerror = reject
        document.head.appendChild(s)
    })
}

const shuffle = <T,>(a: T[]) => {
    const b = [...a]
    for (let i = b.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[b[i], b[j]] = [b[j], b[i]]
    }
    return b
}

type Phase = "start" | "loading" | "play" | "reveal" | "end"

export default function Ohrwurm(props) {
    const { playlistUrl, rounds, startAt, background, ink, accent } = props
    const iframeRef = useRef<HTMLIFrameElement>(null)
    const widget = useRef<any>(null)
    const sounds = useRef<any[]>([])
    const pool = useRef<Set<string>>(new Set())
    const used = useRef<Set<number>>(new Set())
    const stopAt = useRef(0)
    const playing = useRef(false)

    const [phase, setPhase] = useState<Phase>("start")
    const [round, setRound] = useState(0)
    const [stage, setStage] = useState(0)
    const [score, setScore] = useState(0)
    const [current, setCurrent] = useState<any>(null)
    const [choices, setChoices] = useState<string[]>([])
    const [wrong, setWrong] = useState<string[]>([])
    const [won, setWon] = useState(false)
    const [progress, setProgress] = useState(0)
    const [error, setError] = useState("")

    const ask = (fn: string, ...args: any[]) =>
        new Promise<any>((r) => widget.current[fn](...args, r))

    async function start() {
        setError("")
        setPhase("loading")
        try {
            await loadScApi()
            const iframe = iframeRef.current!
            iframe.src =
                "https://w.soundcloud.com/player/?url=" +
                encodeURIComponent(playlistUrl) +
                "&auto_play=false&show_comments=false"
            const w = window.SC.Widget(iframe)
            widget.current = w
            await new Promise<void>((res, rej) => {
                const t = setTimeout(() => rej("timeout"), 15000)
                w.bind(window.SC.Widget.Events.READY, () => {
                    clearTimeout(t)
                    res()
                })
            })
            const all = await ask("getSounds")
            sounds.current = all.filter(
                (s) => s.playable !== false && s.policy !== "BLOCK"
            )
            all.forEach((s) => s.title && pool.current.add(s.title))
            if (sounds.current.length < 4) throw "zu wenige Songs"
            w.bind(window.SC.Widget.Events.PLAY_PROGRESS, (e) => {
                if (!playing.current) return
                setProgress(e.currentPosition - startAt * 1000)
                if (e.currentPosition >= stopAt.current) {
                    w.pause()
                    playing.current = false
                }
            })
            used.current.clear()
            setScore(0)
            nextRound(0)
        } catch {
            setError("Playlist konnte nicht geladen werden. Ist sie öffentlich?")
            setPhase("start")
        }
    }

    async function nextRound(r: number) {
        if (r >= rounds) {
            widget.current.pause()
            return setPhase("end")
        }
        setPhase("loading")
        setRound(r + 1)
        setStage(0)
        setWrong([])
        setProgress(0)
        const list = sounds.current
        let pick
        do {
            pick = list[Math.floor(Math.random() * list.length)]
        } while (used.current.has(pick.id) && used.current.size < list.length)
        used.current.add(pick.id)
        await new Promise((res) =>
            widget.current.load("https://api.soundcloud.com/tracks/" + pick.id, {
                auto_play: false,
                show_comments: false,
                callback: res,
            })
        )
        const cur = await ask("getCurrentSound")
        pool.current.add(cur.title)
        const decoys = shuffle(
            [...pool.current].filter((t) => t !== cur.title)
        ).slice(0, 3)
        setCurrent(cur)
        setChoices(shuffle([cur.title, ...decoys]))
        setPhase("play")
    }

    function play(st = stage) {
        const w = widget.current
        w.seekTo(startAt * 1000)
        stopAt.current = (startAt + STAGES[st]) * 1000
        playing.current = true
        w.play()
    }

    function advance() {
        if (stage >= STAGES.length - 1) return finish(false)
        const next = stage + 1
        setStage(next)
        play(next)
    }

    function guess(t: string) {
        if (t === current.title) {
            setScore((s) => s + POINTS[stage])
            finish(true)
        } else {
            setWrong((w) => [...w, t])
            advance()
        }
    }

    function finish(ok: boolean) {
        widget.current.pause()
        playing.current = false
        setWon(ok)
        setPhase("reveal")
    }

    useEffect(() => () => widget.current?.pause(), [])

    const total = STAGES[STAGES.length - 1]
    const btn = {
        font: "inherit",
        fontWeight: 700,
        padding: "14px 18px",
        border: `2px solid ${ink}`,
        cursor: "pointer",
        borderRadius: 0,
    } as const

    return (
        <div
            style={{
                width: "100%",
                height: "100%",
                background: background,
                color: ink,
                fontFamily: "'Space Grotesk', system-ui, sans-serif",
                padding: 24,
                boxSizing: "border-box",
                overflow: "auto",
            }}
        >
            <div
                style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    borderBottom: `3px solid ${ink}`,
                    paddingBottom: 8,
                    marginBottom: 20,
                }}
            >
                <div style={{ fontFamily: "Anton, Impact, sans-serif", fontSize: 44, textTransform: "uppercase" }}>
                    Ohrwurm
                </div>
                <div style={{ fontWeight: 700, textAlign: "right" }}>
                    {score} Punkte
                    <div style={{ fontWeight: 400, fontSize: 13 }}>
                        Runde {round}/{rounds}
                    </div>
                </div>
            </div>

            {phase === "start" && (
                <div>
                    <p>
                        Du hörst nur einen Hauch vom Song. Jeder Fehlversuch
                        schaltet ein längeres Stück frei. Je früher du richtig
                        liegst, desto mehr Punkte.
                    </p>
                    <button style={{ ...btn, background: ink, color: background }} onClick={start}>
                        Spiel starten
                    </button>
                    {error && <p style={{ color: accent, fontWeight: 600 }}>{error}</p>}
                </div>
            )}

            {phase === "loading" && <p>Lade Song…</p>}

            {phase === "play" && (
                <div>
                    <div style={{ display: "flex", height: 22, border: `2px solid ${ink}`, background: "#fff" }}>
                        {STAGES.map((s, i) => {
                            const prev = STAGES[i - 1] || 0
                            const len = (s - prev) * 1000
                            const fill = Math.max(0, Math.min(1, (progress - prev * 1000) / len))
                            return (
                                <div
                                    key={i}
                                    style={{
                                        position: "relative",
                                        width: `${((s - prev) / total) * 100}%`,
                                        borderRight: i < STAGES.length - 1 ? `2px solid ${ink}` : 0,
                                        background: i <= stage ? "#ffe999" : "transparent",
                                    }}
                                >
                                    <div style={{ position: "absolute", inset: 0, width: `${fill * 100}%`, background: accent }} />
                                </div>
                            )
                        })}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginTop: 6 }}>
                        <span>Stufe {stage + 1}: {STAGES[stage]} Sek.</span>
                        <span>{POINTS[stage]} Punkte möglich</span>
                    </div>
                    <button
                        style={{ ...btn, width: "100%", marginTop: 16, fontSize: 20, background: accent, color: background, borderColor: accent }}
                        onClick={() => play()}
                    >
                        ▶ Abspielen
                    </button>
                    <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
                        {choices.map((t) => {
                            const isWrong = wrong.includes(t)
                            return (
                                <button
                                    key={t}
                                    disabled={isWrong}
                                    onClick={() => guess(t)}
                                    style={{
                                        ...btn,
                                        textAlign: "left",
                                        background: isWrong ? "transparent" : "#fff",
                                        color: ink,
                                        opacity: isWrong ? 0.4 : 1,
                                        textDecoration: isWrong ? "line-through" : "none",
                                    }}
                                >
                                    {t}
                                </button>
                            )
                        })}
                    </div>
                    <button style={{ ...btn, width: "100%", marginTop: 16, background: "transparent", color: ink }} onClick={advance}>
                        Überspringen (+ mehr hören)
                    </button>
                </div>
            )}

            {phase === "reveal" && current && (
                <div style={{ border: `2px solid ${ink}`, background: "#fff", padding: 16 }}>
                    <div style={{ fontFamily: "Anton, Impact, sans-serif", fontSize: 28 }}>
                        {won ? `Richtig! +${POINTS[stage]} Punkte` : "Leider nicht…"}
                    </div>
                    <p>
                        Das war <b>{current.title}</b> von{" "}
                        <a href={current.user.permalink_url} target="_blank" rel="noopener" style={{ color: ink }}>
                            {current.user.username}
                        </a>
                        .{" "}
                        <a href={current.permalink_url} target="_blank" rel="noopener" style={{ color: ink }}>
                            Auf SoundCloud anhören
                        </a>
                    </p>
                    <button style={{ ...btn, background: ink, color: background }} onClick={() => nextRound(round)}>
                        {round >= rounds ? "Ergebnis anzeigen" : "Nächster Song"}
                    </button>
                </div>
            )}

            {phase === "end" && (
                <div style={{ border: `2px solid ${ink}`, background: "#fff", padding: 16 }}>
                    <div style={{ fontFamily: "Anton, Impact, sans-serif", fontSize: 28 }}>
                        {score} von {rounds * POINTS[0]} Punkten
                    </div>
                    <button style={{ ...btn, marginTop: 12, background: ink, color: background }} onClick={start}>
                        Nochmal spielen
                    </button>
                </div>
            )}

            {/* Echter SoundCloud-Player: beim Raten verdeckt, nach der Runde sichtbar (Namensnennung) */}
            <div style={{ height: phase === "reveal" ? 166 : 0, overflow: "hidden", marginTop: 14 }}>
                <iframe ref={iframeRef} width="100%" height="166" scrolling="no" frameBorder="no" allow="autoplay" />
            </div>
            <p style={{ fontSize: 12, marginTop: 24 }}>
                Musik über den offiziellen SoundCloud-Player. Alle Rechte bei den
                Künstler:innen. Nicht-kommerzielles Schulprojekt.
            </p>
        </div>
    )
}

Ohrwurm.defaultProps = {
    playlistUrl: "https://soundcloud.com/hiphop-classics1/sets/mid-90s-hip-hop-94-96",
    rounds: 5,
    startAt: 0,
    background: "#ffd23f",
    ink: "#111111",
    accent: "#2d3cff",
}

// Diese Regler erscheinen rechts in Framer, wenn du die Komponente auswählst
addPropertyControls(Ohrwurm, {
    playlistUrl: { type: ControlType.String, title: "Playlist" },
    rounds: { type: ControlType.Number, title: "Runden", min: 1, max: 20, step: 1 },
    startAt: { type: ControlType.Number, title: "Start (Sek.)", min: 0, max: 120, step: 1 },
    background: { type: ControlType.Color, title: "Hintergrund" },
    ink: { type: ControlType.Color, title: "Text" },
    accent: { type: ControlType.Color, title: "Akzent" },
})
