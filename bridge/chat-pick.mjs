// Which chats get the daily question: SIZE of them a day, taking turns, so all of them are asked every few days and the
// free AI allowance the chats share is left for visitors.
export function pickForDay(list, size, date) {
  if (list.length <= size) return [...list];
  const day = Math.floor(date.getTime() / 86400000);
  const groups = Math.ceil(list.length / size);
  const from = (day % groups) * size;
  return list.slice(from, from + size);
}
