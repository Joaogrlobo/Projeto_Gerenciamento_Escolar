# Imagem do Apache JMeter para os testes de carga, baixado direto da Apache com o checksum conferido.
FROM eclipse-temurin:21-jre

ARG JMETER_VERSION=5.6.3
ARG JMETER_SHA512=5978a1a35edb5a7d428e270564ff49d2b1b257a65e17a759d259a9283fc17093e522fe46f474a043864aea6910683486340706d745fcdf3db1505fd71e689083

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends curl; \
    curl -fsSL -o /tmp/jmeter.tgz "https://archive.apache.org/dist/jmeter/binaries/apache-jmeter-${JMETER_VERSION}.tgz"; \
    echo "${JMETER_SHA512}  /tmp/jmeter.tgz" | sha512sum -c -; \
    tar -xzf /tmp/jmeter.tgz -C /opt; \
    mv "/opt/apache-jmeter-${JMETER_VERSION}" /opt/jmeter; \
    rm -rf /tmp/jmeter.tgz /opt/jmeter/docs /opt/jmeter/printable_docs; \
    apt-get purge -y curl; apt-get autoremove -y; rm -rf /var/lib/apt/lists/*

ENV PATH="/opt/jmeter/bin:${PATH}" \
    JVM_ARGS="-Xms512m -Xmx1g"
WORKDIR /loadtest
ENTRYPOINT ["jmeter"]
