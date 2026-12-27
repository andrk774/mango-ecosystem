FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
LABEL ru.mango.bank="0.5.0"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 BANK_HOME=/state
WORKDIR /app
RUN --mount=type=bind,target=/src --mount=type=secret,id=build_ca \
    set -eu; \
    if [ -f /run/secrets/build_ca ]; then export PIP_CERT=/run/secrets/build_ca; fi; \
    pip install --no-cache-dir --disable-pip-version-check -r /src/requirements.txt; \
    pip check; \
    useradd --uid 11056 --no-create-home mango; \
    install -d -m 700 -o mango -g mango /state; \
    cp -r /src/*.py /src/index.html /src/public /src/licenses /src/requirements.txt /src/README.md /src/docs /app; \
    chmod -R a+rX /app
USER mango
EXPOSE 8470
HEALTHCHECK --start-period=8s --interval=30s --timeout=5s CMD python -c "import urllib.request as r;r.urlopen('http://127.0.0.1:8470/health',timeout=3)"
CMD ["python","-m","uvicorn","main:app","--host","0.0.0.0","--port","8470","--no-access-log","--no-proxy-headers"]
