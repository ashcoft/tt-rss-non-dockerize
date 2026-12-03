declare module '*.vue' {
  import { DefineComponent } from 'vue';
  const component: DefineComponent;
  export default component;
}

declare module '*.css' {
  const content: Record<string, unknown>;
  export default content;
}

declare module '*.less' {
  const content: Record<string, unknown>;
  export default content;
}

declare module 'altcha';
declare module 'altcha/external';
declare module 'altcha/altcha.css';

declare module '*?worker' {
  const workerConstructor: new () => Worker;
  export default workerConstructor;
}
