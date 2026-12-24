FROM quay.io/keycloak/keycloak:26.8.4-2 AS builder
ENV KC_DB=postgres KC_HEALTH_ENABLED=true KC_METRICS_ENABLED=true
COPY themes /opt/keycloak/themes
COPY providers /opt/keycloak/providers
RUN /opt/keycloak/bin/kc.sh build
FROM python:3.12-alpine AS admin-navigation
COPY --from=builder /opt/keycloak/lib/lib/main/org.keycloak.keycloak-themes-26.8.2.jar /tmp/themes.jar
COPY scripts/prepare-admin-navigation.py /tmp/prepare-admin-navigation.py
RUN python /tmp/prepare-admin-navigation.py --jar /tmp/themes.jar --output /theme
FROM quay.io/keycloak/keycloak:26.8.4-2
COPY --from=builder /opt/keycloak/ /opt/keycloak/
COPY --from=admin-navigation --chown=1000:0 /theme/ /opt/keycloak/themes/mango/admin/
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start","--optimized","--import-realm"]
