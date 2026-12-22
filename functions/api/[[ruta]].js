import { atender } from "../../src/index.js";
export const onRequest = ({ request, env }) => atender(request, env);
