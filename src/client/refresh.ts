export function createRefreshGate() {
  let read: symbol | undefined;
  let writing = false;

  return {
    beginRead() {
      if (read || writing) return;
      const request = Symbol();
      read = request;
      return () => {
        if (read !== request) return false;
        read = undefined;
        return true;
      };
    },
    beginWrite() {
      if (writing) return;
      writing = true;
      read = undefined;
      return () => { writing = false; };
    },
    cancelRead() {
      read = undefined;
    },
  };
}
