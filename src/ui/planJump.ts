// Home's Details button: open the Plan page right at that paycheck's plan instead of the top.
let wanted: 'next' | 'last' | null = null;

export const jumpToPaycheckPlan = (which: 'next' | 'last') => {
  wanted = which;
};
export const wantedPlan = () => wanted;
export const planShown = () => {
  wanted = null;
};
