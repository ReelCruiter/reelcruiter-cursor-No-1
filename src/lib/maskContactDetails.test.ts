import { describe, expect, it } from "vitest";
import { chatMessageDisplay, maskContactDetails } from "@/lib/maskContactDetails";
import { chatContactUnlocked } from "@/lib/entitlements";

/**
 * Step 4.3: public comments must not carry usable contact details
 * for viewers outside the conversation, while ordinary text with
 * numbers in it stays exactly as written.
 */
describe("maskContactDetails (Step 4.3)", () => {
  it("masks email addresses", () => {
    expect(maskContactDetails("Mail me at sara.jansen@example.com please")).toBe(
      "Mail me at ••• please"
    );
    expect(maskContactDetails("sara+cv@mail.example.co.uk")).toBe("•••");
  });

  it("masks Dutch and international phone numbers", () => {
    expect(maskContactDetails("Call 06-12345678 tonight")).toBe("Call ••• tonight");
    expect(maskContactDetails("Bel mij: 06 12 34 56 78")).toBe("Bel mij: •••");
    expect(maskContactDetails("WhatsApp +31 6 1234 5678")).toBe("WhatsApp •••");
    expect(maskContactDetails("0031 20 123 4567")).toBe("•••");
    expect(maskContactDetails("020-1234567")).toBe("•••");
  });

  it("masks several details in one comment", () => {
    expect(
      maskContactDetails("Reach me at jan@example.com or 06-87654321, thanks")
    ).toBe("Reach me at ••• or •••, thanks");
  });

  it("leaves ordinary numbers and text untouched", () => {
    const samples = [
      "I have 5 years of experience and can start in 2026",
      "The shift pays 15 per hour for 40 hours a week",
      "Is the job still open after 30-12-2026?",
      "We open at 12:30 and close at 22:00",
      "Room 101, building 4, second floor",
      "I worked there from 2019 to 2021",
      "Order number 1234567890 is on my receipt",
      "Great video, when can I start?",
      "",
    ];
    for (const s of samples) {
      expect(maskContactDetails(s)).toBe(s);
    }
  });

  it("keeps the surrounding sentence readable", () => {
    expect(maskContactDetails("Hi! My number is 06-12345678, call after 18:00.")).toBe(
      "Hi! My number is •••, call after 18:00."
    );
  });
});

/**
 * Step 4.3 chat masking is built but off. With the paywall flag off,
 * chat shows everything. With the flag on, an employer without
 * contact unlock sees a job seeker's contact details masked, with
 * the rest of the message visible.
 */
describe("chatMessageDisplay (Step 4.3, paywall gated)", () => {
  const seekerMessage = "Hi, I can start Monday. Call me on 06-12345678 or mail jan@example.com";

  it("flag off: no masking anywhere in chat", () => {
    const unlocked = chatContactUnlocked(false);
    expect(unlocked).toBe(true);
    expect(
      chatMessageDisplay(seekerMessage, {
        viewerIsEmployer: true,
        isOwnMessage: false,
        contactUnlocked: unlocked,
      })
    ).toEqual({ text: seekerMessage, showUnlockNotice: false });
  });

  it("flag on: employer sees seeker contact details masked, rest visible", () => {
    // A plan without contactUnlock once the paywall is on.
    const display = chatMessageDisplay(seekerMessage, {
      viewerIsEmployer: true,
      isOwnMessage: false,
      contactUnlocked: false,
    });
    expect(display.text).toBe("Hi, I can start Monday. Call me on ••• or mail •••");
    expect(display.showUnlockNotice).toBe(true);
  });

  it("flag on: job seeker always sees their own message in full", () => {
    expect(
      chatMessageDisplay(seekerMessage, {
        viewerIsEmployer: false,
        isOwnMessage: true,
        contactUnlocked: false,
      })
    ).toEqual({ text: seekerMessage, showUnlockNotice: false });
  });

  it("flag on: employer messages and detail-free messages are untouched", () => {
    expect(
      chatMessageDisplay("Our number is 020-1234567", {
        viewerIsEmployer: true,
        isOwnMessage: true,
        contactUnlocked: false,
      })
    ).toEqual({ text: "Our number is 020-1234567", showUnlockNotice: false });

    expect(
      chatMessageDisplay("Sounds good, see you Monday at 9", {
        viewerIsEmployer: true,
        isOwnMessage: false,
        contactUnlocked: false,
      })
    ).toEqual({ text: "Sounds good, see you Monday at 9", showUnlockNotice: false });
  });

  it("flag on with an unlocked plan: no masking", () => {
    expect(chatContactUnlocked(true, "pilot")).toBe(true);
    expect(
      chatMessageDisplay(seekerMessage, {
        viewerIsEmployer: true,
        isOwnMessage: false,
        contactUnlocked: chatContactUnlocked(true, "pilot"),
      })
    ).toEqual({ text: seekerMessage, showUnlockNotice: false });
  });
});
