import {simulateRequest} from "./rules-compiler.js";

self.onmessage = ({data}) => {
  try { self.postMessage({result:simulateRequest(data.entries,data.request,data.ruleIds)}); }
  catch (error) { self.postMessage({error:error.message}); }
};
