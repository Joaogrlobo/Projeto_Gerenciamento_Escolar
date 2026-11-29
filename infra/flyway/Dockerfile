FROM flyway/flyway:13-alpine
COPY sql /flyway/migrations
COPY migrate-all.sh /usr/local/bin/migrate-all.sh
ENTRYPOINT ["/bin/sh", "/usr/local/bin/migrate-all.sh"]
