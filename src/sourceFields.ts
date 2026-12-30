/** Register inputs for a claim. Settings supply the comparison date and threshold. */
export function sourceFields(field: string): string[] {
  switch (field) {
    case 'stage':
      return ['due', 'reminders', 'last']
    case 'late':
      return ['due']
    case 'since':
      return ['last']
    case 'promise':
      return ['notes']
    default:
      return [field]
  }
}
