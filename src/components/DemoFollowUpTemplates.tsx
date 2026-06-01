"use client";

import { useState } from "react";

interface Template {
  name: string;
  channel: string;
  text: string;
}

interface Section {
  title: string;
  description?: string;
  accent: string;
  templates: Template[];
}

const SECTIONS: Section[] = [
  {
    title: "Same-Day Follow-Up",
    description: "Within 2 hours of the call",
    accent: "#fbbf24",
    templates: [
      {
        name: "Good call (interested but didn't close)",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], Pat here. Just thinking through what we discussed on the call. I genuinely think [their biggest pain point, e.g., 'your CSRs spending 4 hours/day on repeat questions'] is the lowest hanging fruit and we could automate it in under 2 weeks. Let me show you something tomorrow, got an idea that could save you [specific number, e.g., $3K/month in payroll'] right out the gate. What time works?",
      },
      {
        name: "They said \"let me think about it\"",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], Pat. I respect you wanting to think it over. I'd be doing you a disservice if I didn't tell you this though: every week you're running [their business] without these agents is another week your competitors are catching up. I'll send you a quick video tomorrow showing exactly what I'd build for you first and why. If it doesn't make sense after that, no stress. Cool?",
      },
      {
        name: "Partner / spouse wasn't on the call",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], Pat here. Totally understand you need [your partner/husband/wife] on board. I've got an idea: send them this quick video I made. It breaks down exactly what we'd build and the ROI in 3 minutes. If they've got questions, I'm happy to hop on a quick 10 min call with both of you. Here's the link: [LOOM VIDEO]",
      },
    ],
  },
  {
    title: "Day 2-3: Value-Driven",
    accent: "#60a5fa",
    templates: [
      {
        name: "\"I had an idea for your business\"",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], had an idea after our call that I think could be massive for [their business type, e.g., 'your roofing company']. What if we built an AI agent that [specific idea, e.g., 'answered every incoming call 24/7, booked estimates automatically, and followed up with no-shows']? I've seen this alone add [specific result, e.g., '$30K/month in extra booked jobs'] for a company your size. Shot a quick 2 min video showing you what I mean: [LOOM LINK]",
      },
      {
        name: "Proof from a similar client",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], just got off our weekly review with one of our [similar niche, e.g., 'accounting firm'] clients. We built them a CFO bot 6 weeks ago and they've already [specific result, e.g., 'cut their bookkeeping team's workload by 40% and identified $12K in wasted monthly expenses']. Their setup is almost identical to what we'd do for you. Want me to send over the case study?",
      },
      {
        name: "Market research angle",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], me and the team were just doing some research on [their industry/niche] businesses in [their city/area]. Turns out [specific finding, e.g., 'there are 3 other companies in your area already using AI to handle their intake process']. The good news is they're all doing it badly. We could build you something that eats their lunch. Want me to show you what I mean?",
      },
    ],
  },
  {
    title: "Day 4-5: Urgency Plays",
    accent: "#fb923c",
    templates: [
      {
        name: "\"Someone else in your area\"",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], I just had someone else in [their city/area] reach out for our help with their [business type]. I don't wanna sign them on since we already spoke and I'd rather work with you, but I can only hold the spot for another 48 hours. Are we rocking and rolling with this or should I let them know we can help them?",
      },
      {
        name: "Founding member pricing",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], quick heads up. We're about to raise our pricing on the AI Agent Build from [current price] to [new price] because demand has gone through the roof. Since we already spoke and I told you [current price], I can honor that for you if we get moving this week. After that it's the new price. No pressure, just wanted to give you a heads up since I liked you guys.",
      },
    ],
  },
  {
    title: "Unresponsive Lead Sequence",
    accent: "#c084fc",
    templates: [
      {
        name: "Day 3 — light check-in",
        channel: "Text",
        text: "Hey [NAME], you alive? haha. Seriously though, I've been thinking about [their business] and I've got 3 ideas that could [specific outcome, e.g., 'add $20K/month to your bottom line through automation']. Just need 5 min of your time. What's your schedule look like this week?",
      },
      {
        name: "Day 5 — founder reach-in",
        channel: "Text",
        text: "[NAME] what's going on man, this is Pat (I'm the founder). I know you spoke with [closer name] and I wanted to chat for 5 min because I genuinely think we can help you [specific outcome]. You free now?",
      },
      {
        name: "Day 7 — final push / close file",
        channel: "Text",
        text: "Hey [NAME], I'm going to assume you're not interested and close out your file. No hard feelings at all. If things change and you want to explore what AI could do for [their business type], my number is always open. Appreciate your time either way, man.",
      },
    ],
  },
  {
    title: "Funny / Casual",
    accent: "#f472b6",
    templates: [
      {
        name: "Competitor name drop",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], I'm calling about [competitor name in their space]. Give me a call back asap. (kidding, it's Pat from the AI build call. But seriously, let's chat. Are you free tomorrow?)",
      },
      {
        name: "\"Did I do something wrong?\"",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], did I say something wrong? You've been ghosting me harder than my ex. I promise the AI agent build is way better than another date with her. 5 min tomorrow?",
      },
      {
        name: "Voicemail drop",
        channel: "Voicemail",
        text: "Hey [NAME], it's Pat. I know you're busy running a [their business type] and probably putting out fires. I wouldn't be calling if I didn't think we could genuinely save you [specific number] hours a week and make you [specific number] more revenue. Give me a ring back when you've got 5 min. Cheers.",
      },
    ],
  },
  {
    title: "Pain-Driven",
    accent: "#f87171",
    templates: [
      {
        name: "Cost of inaction",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], quick question. How much is it costing you every month to NOT have these AI agents built? Because from what I saw on our call, you're spending at least [specific number, e.g., '$8K/month on payroll for tasks an AI could do for a fraction of that']. That's [annual number, e.g., '$96K/year'] walking out the door. The build pays for itself in the first 60 days. Want me to prove it to you?",
      },
      {
        name: "Competitor fear",
        channel: "Text / WhatsApp",
        text: "Hey [NAME], not trying to be dramatic but I've gotta be honest with you. The businesses in [their space] that are adopting AI right now are going to eat the ones that aren't. It's not a matter of IF, it's WHEN. The question is: do you want to be the one doing the eating, or the one getting eaten? Let's get you set up.",
      },
    ],
  },
];

const RULES: { heading: string; items: string[] }[] = [
  {
    heading: "Non-Negotiables",
    items: [
      "Follow up every single day with your hot list. No exceptions.",
      "Always connect on personal cell after the demo. Confirm they saved your number before the call ends.",
      "Never use automated follow-up for post-demo leads. Every message is personalized.",
      "Always set a follow-up before the call wraps (BAFMAM: book a meeting from a meeting).",
      "Re-build rapport for 2-3 min AFTER the close attempt fails. Don't change your energy. Stay warm.",
      "Push hard to close ON the call. Follow-up is a supplement, not a replacement for 1-call close skills.",
      "30-40% of closes come from follow-up. But 60-70% come from the call itself. Nail both.",
    ],
  },
  {
    heading: "Framework",
    items: [
      "Day 0 (same day): Value-driven text + set expectation for next touchpoint",
      "Day 1-2: Send a Loom video with a specific idea for their business",
      "Day 3-4: Proof / social proof from a similar client",
      "Day 5-7: Urgency plays (area exclusivity, pricing changes, competitor in their market)",
      "Day 7+: Unresponsive sequences (funny, casual, founder reach-in)",
      "If they go warm: Move to warm list, touch base weekly with value",
    ],
  },
  {
    heading: "AI Agent Build Specifically",
    items: [
      "Always reference the specific agents you'd build for THEM (not generic AI talk).",
      "Use real dollar amounts: \"This agent will save you $X/month in payroll\" or \"add $X/month in revenue\".",
      "Send Loom videos showing similar agent builds you've done (visual proof converts).",
      "The 12-36 month urgency window is real. Use it. AGI is coming and businesses that aren't prepared will get left behind.",
      "The audit is the bridge. If they won't commit to a full build, sell them the $1K audit first. Then convert to build.",
    ],
  },
];

export default function DemoFollowUpTemplates() {
  const [open, setOpen] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [openTemplate, setOpenTemplate] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  function copy(key: string, text: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(key);
        setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
      });
    }
  }

  return (
    <div
      className="card"
      style={{
        padding: 0,
        borderColor: "rgba(251, 191, 36, 0.4)",
        background: "linear-gradient(180deg, rgba(251, 191, 36, 0.05) 0%, var(--surface) 100%)",
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "14px 18px",
          background: "transparent",
          border: "none",
          color: "var(--text)",
          cursor: "pointer",
          fontFamily: "inherit",
          textAlign: "left",
        }}
      >
        <span
          style={{
            fontSize: 10,
            fontWeight: 800,
            letterSpacing: 0.6,
            padding: "3px 7px",
            borderRadius: 4,
            background: "var(--accent)",
            color: "#0b0d10",
          }}
        >
          PINNED
        </span>
        <span style={{ fontSize: 15, fontWeight: 700, flex: 1 }}>
          📋 Demo Follow-Up Templates · AI Agent Build
        </span>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {SECTIONS.reduce((n, s) => n + s.templates.length, 0)} templates
        </span>
        <span
          style={{
            fontSize: 14,
            color: "var(--text-muted)",
            transform: open ? "rotate(90deg)" : "rotate(0deg)",
            transition: "transform 0.18s var(--ease-out)",
            display: "inline-block",
          }}
        >
          ▶
        </span>
      </button>

      {open && (
        <div style={{ padding: "0 18px 18px", display: "grid", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>
            Written in Pat's voice. For AI Agent Build offer ($15K-$40K). Personal, direct, no corporate BS.
          </p>

          {SECTIONS.map((section) => {
            const sectionOpen = openSection === section.title;
            return (
              <div
                key={section.title}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  background: "var(--surface-2)",
                  overflow: "hidden",
                }}
              >
                <button
                  type="button"
                  onClick={() => setOpenSection(sectionOpen ? null : section.title)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 12px",
                    background: "transparent",
                    border: "none",
                    color: "var(--text)",
                    cursor: "pointer",
                    fontFamily: "inherit",
                    textAlign: "left",
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 2,
                      background: section.accent,
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>{section.title}</span>
                  {section.description && (
                    <span style={{ fontSize: 11, color: "var(--text-faint)" }}>{section.description}</span>
                  )}
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "2px 6px",
                      borderRadius: 3,
                      background: "var(--surface-3)",
                      color: "var(--text-muted)",
                    }}
                  >
                    {section.templates.length}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      color: "var(--text-muted)",
                      transform: sectionOpen ? "rotate(90deg)" : "rotate(0deg)",
                      transition: "transform 0.15s var(--ease-out)",
                      display: "inline-block",
                    }}
                  >
                    ▶
                  </span>
                </button>

                {sectionOpen && (
                  <div style={{ padding: "0 12px 12px", display: "grid", gap: 8 }}>
                    {section.templates.map((tpl) => {
                      const key = `${section.title}::${tpl.name}`;
                      const isOpen = openTemplate === key;
                      return (
                        <div
                          key={key}
                          style={{
                            border: "1px solid var(--border)",
                            borderRadius: 6,
                            background: "var(--surface)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "8px 10px",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setOpenTemplate(isOpen ? null : key)}
                              style={{
                                flex: 1,
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                background: "transparent",
                                border: "none",
                                color: "var(--text)",
                                cursor: "pointer",
                                fontFamily: "inherit",
                                textAlign: "left",
                                padding: 0,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 10,
                                  color: "var(--text-muted)",
                                  transform: isOpen ? "rotate(90deg)" : "rotate(0deg)",
                                  transition: "transform 0.15s var(--ease-out)",
                                  display: "inline-block",
                                  width: 10,
                                }}
                              >
                                ▶
                              </span>
                              <span style={{ fontSize: 12, fontWeight: 600, flex: 1 }}>{tpl.name}</span>
                              <span
                                style={{
                                  fontSize: 9,
                                  fontWeight: 700,
                                  padding: "2px 6px",
                                  borderRadius: 3,
                                  background: "var(--surface-3)",
                                  color: "var(--text-muted)",
                                  letterSpacing: 0.4,
                                  textTransform: "uppercase",
                                }}
                              >
                                {tpl.channel}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => copy(key, tpl.text)}
                              className="btn btn-ghost"
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: "4px 8px",
                                color: copied === key ? "#4ade80" : "var(--text-muted)",
                                borderColor: copied === key ? "rgba(34, 197, 94, 0.4)" : "var(--border)",
                              }}
                            >
                              {copied === key ? "✓ Copied" : "Copy"}
                            </button>
                          </div>
                          {isOpen && (
                            <div
                              style={{
                                padding: "10px 12px 12px",
                                fontSize: 12.5,
                                lineHeight: 1.55,
                                color: "var(--text)",
                                whiteSpace: "pre-wrap",
                                borderTop: "1px solid var(--border)",
                                background: "var(--surface-2)",
                              }}
                            >
                              {tpl.text}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          <div
            style={{
              border: "1px dashed var(--border-strong)",
              borderRadius: 8,
              padding: 14,
              background: "var(--surface-2)",
              display: "grid",
              gap: 14,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 0.4, color: "var(--text)" }}>
              Rules for Follow-Up
            </div>
            {RULES.map((block) => (
              <div key={block.heading} style={{ display: "grid", gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--accent)", letterSpacing: 0.4, textTransform: "uppercase" }}>
                  {block.heading}
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                  {block.items.map((item, i) => (
                    <li key={i} style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 10, color: "var(--text-faint)", fontStyle: "italic", textAlign: "right" }}>
            Source: Pro Plan · Demo Follow-Up Templates · May 2026
          </div>
        </div>
      )}
    </div>
  );
}
