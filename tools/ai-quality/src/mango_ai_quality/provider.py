import os
from urllib.parse import urlsplit
import httpx


class Provider:
    def __init__(self, provider, model, *, transport=None, key=None):
        if provider not in ('openai', 'anthropic') or not model.strip():
            raise ValueError('Specify a provider and model')
        self.provider, self.model = provider, model
        key = key or os.environ.get('OPENAI_API_KEY' if provider == 'openai' else 'ANTHROPIC_API_KEY')
        if not key:
            raise ValueError('Provider API key is not configured in the environment')
        endpoint = os.environ.get('MANGO_AI_BASE_URL')
        if endpoint:
            parsed=urlsplit(endpoint)
            if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
                raise ValueError('Use a trusted HTTPS endpoint without credentials or query')
        transport_module=httpx
        if provider == 'anthropic':
            import httpx2
            transport_module=httpx2
        http=transport_module.Client(transport=transport, proxy=os.environ.get('MANGO_AI_PROXY'),
                          trust_env=False, follow_redirects=False, timeout=45)
        self.http=http
        args={'api_key':key,'http_client':http,'max_retries':0}
        if endpoint: args['base_url']=endpoint
        if provider == 'openai':
            from openai import OpenAI
            self.client=OpenAI(**args)
        else:
            from anthropic import Anthropic
            self.client=Anthropic(**args)

    def complete(self, messages):
        if sum(len(m['content']) for m in messages)>20000:
            raise ValueError('Fixture context exceeds 20,000 characters')
        if self.provider == 'openai':
            value=self.client.chat.completions.create(model=self.model, messages=messages, max_completion_tokens=512)
            if not value.choices or value.choices[0].finish_reason != 'stop':
                raise ValueError('Incomplete provider response')
            text=value.choices[0].message.content
        else:
            system=[]; conversation=[]
            for message in messages:
                if message['role']=='system':
                    if conversation: raise ValueError('System message after conversation')
                    system.append(message['content'])
                else: conversation.append(message)
            value=self.client.messages.create(model=self.model, system='\n\n'.join(system), messages=conversation, max_tokens=512)
            if value.stop_reason != 'end_turn': raise ValueError('Incomplete provider response')
            text='\n'.join(b.text for b in value.content if b.type=='text')
        if not isinstance(text,str) or not text.strip(): raise ValueError('Empty provider response')
        return text

    def close(self):
        self.client.close()


class CompletionResult:
    def __init__(self, text): self.text=text
    def get_completions(self): return [self.text]


class MangoCompletionFn:
    """OpenAI Evals CompletionFn protocol, usable with an external Evals install."""
    def __init__(self, provider, model=None, **_): self.client=Provider(provider, model or os.environ.get('MANGO_AI_MODEL',''))
    def __call__(self, prompt, **_):
        messages=prompt if isinstance(prompt,list) else [{'role':'user','content':prompt}]
        return CompletionResult(self.client.complete(messages))
