import json
import unittest
import httpx
from mango_ai_quality.cli import chunks,encoding,grade
from mango_ai_quality.provider import Provider


class QualityTests(unittest.TestCase):
    def test_unicode_chunks_are_lossless_and_bounded(self):
        enc=encoding('o200k_base')
        source=('Русский текст 👨‍👩‍👧‍👦 中文 <|endoftext|>\n'*70)
        result=chunks(source,19,enc)
        self.assertEqual(''.join(result),source)
        self.assertTrue(all(len(enc.encode(s,disallowed_special=()))<=19 for s in result))

    def test_grade_rejects_empty_extra_data_or_invented_fact(self):
        case={'expected':{'count':3}}
        for answer in ['', '{}', '{"count":4}', '{"count":3,"invented":true}', '```json\n{"count":3}\n```']:
            self.assertFalse(grade(case,answer))
        self.assertTrue(grade(case,'{ "count": 3 }'))

    def test_openai_wire_and_empty_response(self):
        for text in ['Ответ','']:
            calls=[]
            def handle(request):
                calls.append(request)
                return httpx.Response(200,json={'id':'fixture','object':'chat.completion','created':0,'model':'fixture',
                    'choices':[{'index':0,'finish_reason':'stop','message':{'role':'assistant','content':text}}]})
            client=Provider('openai','fixture',key='fixture',transport=httpx.MockTransport(handle))
            try:
                if text: self.assertEqual(client.complete([{'role':'user','content':'Hi'}]),text)
                else:
                    with self.assertRaises(ValueError):client.complete([{'role':'user','content':'Hi'}])
            finally:client.close()
            self.assertEqual(len(calls),1)
            self.assertEqual(json.loads(calls[0].content)['max_completion_tokens'],512)

    def test_failed_request_not_retried(self):
        calls=[]
        def handle(request):
            calls.append(request);return httpx.Response(429,json={'error':{'message':'fixture','type':'rate_limit'}})
        client=Provider('openai','fixture',key='fixture',transport=httpx.MockTransport(handle))
        try:
            with self.assertRaises(Exception): client.complete([{'role':'user','content':'Hi'}])
        finally:client.close()
        self.assertEqual(len(calls),1)

    def test_anthropic_wire_format(self):
        import httpx2
        calls=[]
        def handle(request):
            calls.append(request)
            return httpx2.Response(200,json={'id':'fixture','type':'message','role':'assistant',
                'model':'fixture','content':[{'type':'text','text':'Ответ'}],
                'stop_reason':'end_turn','stop_sequence':None,'usage':{'input_tokens':5,'output_tokens':2}})
        client=Provider('anthropic','fixture',key='fixture',transport=httpx2.MockTransport(handle))
        try:self.assertEqual(client.complete([{'role':'system','content':'Rules'},{'role':'user','content':'Hi'}]),'Ответ')
        finally:client.close()
        wire=json.loads(calls[0].content)
        self.assertEqual(wire['system'],'Rules');self.assertEqual(wire['max_tokens'],512)


if __name__=='__main__':unittest.main()
