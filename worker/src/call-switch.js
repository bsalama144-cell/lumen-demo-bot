// What the call notes do on their own, beyond writing notes that only Baraa sees. Everything here reaches a prospect, so
// each line was turned on by Baraa's own yes and by nothing else: all three on 27 Dec 2026. To turn one off, set it to
// false: the notes then say what it would have done.
//   bookings  book the next call at the hour they agreed on, a phone call or a Google Meet, and put a booking right that
//             was typed in the wrong time zone. GoHighLevel then sends its usual booking text with the hour (and the link)
//   retry     move a booked call nobody answered to another day and hour, once, with the same booking text (missed.js)
//   line      save one personal sentence for the text that goes out an hour before the call, in the contact field "Call
//             Line" (lineField). The workflow Call Back Reminders puts it in that text, and sends the plain one without it
export const SWITCH = { bookings: true, retry: true, line: true, lineField: "qGK4imR3IUg3RTPAIbrz" };
