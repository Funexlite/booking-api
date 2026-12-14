let fixed = null;

export const now = () => (fixed ? new Date(fixed.getTime()) : new Date());

export const setNow = (date) => {
  fixed = date ? new Date(date) : null;
};