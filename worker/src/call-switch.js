// What the call notes may do on their own, beyond writing notes that only Baraa sees. Everything here reaches a prospect,
// so each line is turned on by Baraa's own yes and by nothing else.
//   bookings  book the next call at the hour they agreed on, and put a booking right that was typed in the wrong time
//             zone. GoHighLevel then sends its usual booking text with the hour
//   retry     move a booked call nobody answered to another day and hour, once, with the same booking text
//   line      save one personal sentence for the text that goes out an hour before the call (contact field lineField)
export const SWITCH = { bookings: false, retry: false, line: false, lineField: "" };
