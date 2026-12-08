import { ImageResponse } from "next/og";

export const alt = "Brakebit — token risk review";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Spec-sheet OG card: hairlines, four-square mark, one cyan focal tile. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#FFFFFF",
          color: "#0A0A0A",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            flex: 1,
            flexDirection: "column",
            justifyContent: "space-between",
            margin: 48,
            border: "1px solid #E6E8EC",
            padding: 56,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ display: "flex", width: 64, height: 64, flexWrap: "wrap" }}>
              <div
                style={{
                  width: 28,
                  height: 28,
                  marginRight: 8,
                  marginBottom: 8,
                  background: "#666666",
                  opacity: 0.45,
                }}
              />
              <div
                style={{
                  width: 28,
                  height: 28,
                  marginBottom: 8,
                  background: "#0B7285",
                }}
              />
              <div
                style={{
                  width: 28,
                  height: 28,
                  marginRight: 8,
                  background: "#666666",
                  opacity: 0.45,
                }}
              />
              <div
                style={{
                  width: 28,
                  height: 28,
                  background: "#666666",
                  opacity: 0.45,
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 44,
                fontWeight: 600,
                letterSpacing: "-0.04em",
              }}
            >
              Brakebit
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div
              style={{
                display: "flex",
                fontSize: 64,
                fontWeight: 600,
                letterSpacing: "-0.04em",
                lineHeight: 1.05,
                maxWidth: 900,
              }}
            >
              Token risk review before you buy
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 28,
                color: "#666666",
                maxWidth: 820,
                lineHeight: 1.35,
              }}
            >
              Mint and freeze authority, LP lock, liquidity, and holder signals.
              Risk indicators only, not investment advice.
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid #E6E8EC",
              paddingTop: 28,
              fontSize: 22,
              color: "#666666",
            }}
          >
            <div style={{ display: "flex" }}>Six signals · Solana-first</div>
            <div style={{ display: "flex", color: "#0B7285", fontWeight: 600 }}>
              brakebit.com
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
